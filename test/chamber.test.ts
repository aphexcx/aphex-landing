// Chamber's story (src/visualizer/scenes/chamber.ts), without a GPU: what its update() hands to its shaders.
//  - any chapter can follow any other at any moment, and what is on screen glides there (only the drop cuts);
//  - a neon ring passes on every beat of the groove, the heavier one on the bar's first, whatever came before;
//  - its door, its windows and its roof stand where the chapter's progress says, for a chapter of any length;
//  - its exit works from every chapter, and called off it leaves the show as it was;
//  - a page that stood still goes on where it was; a scene that was not seen, if only for a frame, begins anew;
//  - an outro held for minutes is never a black screen; no number is ever broken, whatever a frame holds.
// Run with `npm test` (esbuild bundles this for node, then node --test runs it).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { AT_REST, Frame } from '../src/visualizer/scene';
import { Chapter, CHAPTERS, Story } from '../src/visualizer/story';
import { Chamber, inHall, ride } from '../src/visualizer/scenes/chamber';
import { Packed } from '../src/visualizer/stock';

type Values = { [name: string]: { value: unknown } };
interface Inside { u: Values; here: boolean; pass: number; logo: THREE.Mesh; corridor: THREE.Mesh; hall: THREE.Mesh; route: number }
const inside = function (c: Chamber): Inside { return c as unknown as Inside; };
const n1 = function (c: Chamber, name: string): number { return inside(c).u[name].value as number; };
const v4 = function (c: Chamber, name: string): THREE.Vector4 { return inside(c).u[name].value as THREE.Vector4; };

const COLORS = { a: new THREE.Color('#eaf7ff'), b: new THREE.Color('#3fb6ff'), c: new THREE.Color('#1b2dff') };
const DT = 1 / 60;

/** One scene played by a made-up track: chapters by name and length, a beat clock that starts wherever it likes. */
class Player {
  scene = new Chamber();
  beat: number;
  time = 0;
  /** The page's count of its frames (Frame.frame): it runs on while the scene is not seen, and not while the page stands still. */
  count = 0;
  drops = 0;
  last: Chapter | null = null;
  from: Chapter | null = null;
  move: Partial<Frame> = {};
  /** How far the beat clock is ahead of the count of bars and phrases (the engine begins that count anew at a drop). */
  origin = 0;
  constructor(public bpm = 140, beat0 = 0.37) { this.beat = beat0; this.scene.resize(1920, 1080); this.enter(); }
  enter(): void { this.scene.enter(); inside(this.scene).route = 0; this.time = 0; this.drops = 0; this.last = null; }
  frame(chapter: Chapter, into: number, length: number | null, dt = DT): Frame {
    const phase = this.beat - Math.floor(this.beat), index = Math.floor(this.beat);
    const kick = chapter !== 'breakdown';
    const entered = chapter !== this.last;
    if (entered && chapter === 'drop') this.drops++;
    const story: Story = {
      chapter, p: length === null ? 1 - Math.exp(-into / 64) : Math.min(1, into / length), beatsIn: into, beatsLeft: length === null ? null : Math.max(0, length - into),
      toDrop: chapter === 'build' && length !== null ? Math.max(0, length - into) : null, drops: this.drops, vocal: 0, source: length === null ? 'microphone' : 'decks', entered, from: this.last,
    };
    this.last = chapter;
    const audio = {
      time: this.time, dt, bpm: this.bpm, beatPos: this.beat + this.origin, beatPhase: phase, beatIndex: index, beatInBar: ((index % 4) + 4) % 4, barPhase: ((((index % 4) + 4) % 4) + phase) / 4,
      beat: Math.exp(-phase * 5), kick: kick ? Math.exp(-phase * 8) : 0, bass: 0.5, mid: 0.5, high: 0.4, level: 0.5, intensity: kick ? 0.9 : 0.12,
      dropFlash: chapter === 'drop' ? Math.exp(-into) : 0, micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: !kick,
      onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: chapter === 'drop' && entered, onBreakdown: false, onFalseReturn: false,
    };
    return Object.assign({ audio, t: this.time, beats: this.time * this.bpm / 60, travel: 0, dt, colors: COLORS, frame: ++this.count, variant: Math.floor(this.beat / 16), story }, AT_REST, this.move) as unknown as Frame;
  }
  /** `beats` of a chapter from `into` on; `each` sees the scene after every frame. */
  play(chapter: Chapter, beats: number, o: { into?: number; length?: number | null; each?: (into: number) => void } = {}): void {
    const step = DT * this.bpm / 60, from = o.into || 0, length = o.length === undefined ? beats : o.length;
    for (let b = 0; b < beats; b += step) {
      this.scene.update(this.frame(chapter, from + b, length));
      if (o.each) o.each(from + b);
      this.beat += step;
      this.time += DT;
    }
  }
}

function numbers(v: unknown): number[] {
  return typeof v === 'number' ? [v]
    : v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4 ? v.toArray()
    : v instanceof THREE.Color ? [v.r, v.g, v.b] : Array.isArray(v) ? v.reduce(function (all: number[], x) { return all.concat(numbers(x)); }, [])
    : v instanceof THREE.Matrix3 || v instanceof THREE.Matrix4 ? Array.from(v.elements) : [];
}
function broken(c: Chamber): string[] {
  const u = inside(c).u;
  return Object.keys(u).filter(function (k) { return numbers(u[k].value).some(function (x) { return !Number.isFinite(x); }); })
    .concat(numbers(inside(c).logo.matrix).every(Number.isFinite) ? [] : ['the logo']);
}

test('Chamber: any chapter follows any other: it comes to the right world, and nothing on screen jumps but at the drop', function () {
  const p = new Player();
  const at = new THREE.Vector3(), was = new THREE.Vector3();
  for (const from of CHAPTERS) for (const to of CHAPTERS) {
    if (from === to) continue;
    const what = from + ' to ' + to;
    p.enter();
    p.play(from, 13.4, { length: 32 });
    was.setFromMatrixPosition(inside(p.scene).logo.matrix);
    let fov = p.scene.camera.fov, worst = 0, passed = -1;
    p.play(to, 24, { length: 64, into: 3, each: function (into) {
      assert.deepEqual(broken(p.scene), [], what);
      const s = inside(p.scene);
      if (passed < 0 && s.here === inHall(to) && s.pass === 0) passed = into - 3;
      assert.ok(s.corridor.visible || s.hall.visible, what + ': a world is drawn');
      at.setFromMatrixPosition(s.logo.matrix);
      if (to !== 'drop') worst = Math.max(worst, at.distanceTo(was) / Math.max(4, was.length()), Math.abs(p.scene.camera.fov - fov) / 40);
      was.copy(at);
      fov = p.scene.camera.fov;
    } });
    assert.ok(passed >= 0 && passed < 8.3, what + ': through after ' + passed.toFixed(1) + ' beats');
    assert.ok(worst < 0.16, what + ': the logo and the lens glide (the worst frame: ' + worst.toFixed(3) + ')');
  }
});

test('Chamber: a ring passes on every beat of the groove, the heavier one on the bar, whatever tempo and whatever came before', function () {
  // a bulkhead's ring stands at (id + 0.5) * 4.5 + scroll; it passes the camera (z = 0) when the scroll is half a bay past a whole one
  for (const [bpm, before] of [[132, null], [150, null], [174, null], [140, 'intro'], [140, 'breakdown'], [128, 'peak']] as Array<[number, Chapter | null]>) {
    const p = new Player(bpm, 2.61);
    if (before) p.play(before, 20.3);
    let last = NaN, passes = 0, off = 0;
    p.play('groove', 72, { length: null, each: function (into) {
      // the scroll starts again every 32 bays: counted on from the frame before
      const now = n1(p.scene, 'uScroll') / 4.5 - 0.5, bays = last === last ? last + (((now - last) % 32) + 32) % 32 : now, beat = p.beat;
      if (into > 16 && last === last && Math.floor(bays) !== Math.floor(last)) {
        passes++;
        const nearest = Math.round(beat);
        off = Math.max(off, Math.abs(beat - nearest));
        const id = ((-Math.floor(bays) - 1) % 32 + 32) % 32;
        assert.equal(id % 4 === 0, ((nearest % 4) + 4) % 4 === 0, bpm + ' BPM: the heavier ring is the bar\'s');
      }
      last = bays;
    } });
    assert.ok(passes >= 54 && passes <= 57, bpm + ' BPM after ' + before + ': one ring a beat (' + passes + ' in 56)');
    assert.ok(off <= DT * bpm / 60 + 1e-6, bpm + ' BPM after ' + before + ': on the beat to the frame (' + off.toFixed(3) + ')');
  }
});

test('ride: never slower than nine tenths of its rate, never faster than 1.6 times, and on the clock within seven beats', function () {
  for (let e = -2; e < 2; e += 0.25) {
    let pos = 100, clock = 100 + e;
    for (let i = 0; i < 200; i++) {
      const next = ride(pos, 0.04, 1, clock + 0.04, 4);
      assert.ok(next - pos >= 0.036 - 1e-9 && next - pos <= 0.064 + 1e-9);
      pos = next;
      clock += 0.04;
    }
    const left = ((pos - clock) % 4 + 6) % 4 - 2;
    assert.ok(Math.abs(left) < 1e-9, 'from ' + e + ' bays off: ' + left);
  }
  assert.equal(ride(3, 0, 1, 4.7, 4), 3, 'no beat, no way');
});

test('Chamber: the door is shut as the story begins, unlocks from the middle out, and is open at its end, however long the intro', function () {
  for (const length of [4, 16, 34, 128]) {
    const p = new Player();
    let open = 0, first = [9, 9, 9, 9];
    p.play('intro', length, { each: function (into) {
      const d = v4(p.scene, 'uDoor'), free = v4(p.scene, 'uFree').toArray();
      if (into / length < 0.6) assert.ok(d.y < 0.05, length + ' beats: shut at ' + (into / length).toFixed(2));
      assert.ok(d.y >= open - 1e-6, 'it only opens');
      open = d.y;
      first = first.map(function (at, i) { return at === 9 && free[i] > 0.5 ? into / length : at; });
    } });
    if (length >= 16) {
      assert.ok(first[0] < first[1] && first[1] < first[2] && first[2] < first[3], length + ' beats: ring by ring ' + first.map(function (x) { return x.toFixed(2); }).join(' '));
      assert.ok(open > 4.5, length + ' beats: open at the end (' + open.toFixed(2) + ')');
    }
    p.play('groove', 8, { length: null });
    assert.ok(v4(p.scene, 'uDoor').x > 5, 'and behind us in the groove');
  }
});

test('Chamber: the drop is there on its first frame, from any chapter, also when a jump lands in the middle of it', function () {
  for (const from of CHAPTERS) for (const into of [0, 7]) {
    const p = new Player();
    p.play(from === 'drop' ? 'peak' : from, 9.2, { length: 32 });
    p.scene.update(p.frame('drop', into, 16));
    const s = inside(p.scene);
    assert.ok(s.here && s.pass === 0 && s.hall.visible && !s.corridor.visible, from + ': in the hall at once');
    const size = n1(p.scene, 'uLogoS') / (new THREE.Vector3().setFromMatrixPosition(s.logo.matrix).length() * Math.tan(p.scene.camera.fov * Math.PI / 360) * 16 / 9);
    assert.ok(size > 0.6 && size < 1.15, from + ': the logo as wide as the hall (' + size.toFixed(2) + ' of the frame)');
    if (into > 0) assert.ok(n1(p.scene, 'uOpen') === 1 && n1(p.scene, 'uFly') > 0.9, 'the roof is long gone');
  }
});

test('Chamber: from every place the peak shows it, the logo hangs clear of the pillars', function () {
  const p = new Player(140, 0.2);
  p.play('drop', 16);
  const m = new THREE.Matrix3(), side = new THREE.Vector3(), mid = new THREE.Vector3();
  let widest = 0, count = 0;
  p.play('peak', 150, { length: null, each: function () {
    const u = inside(p.scene).u, half = n1(p.scene, 'uLogoS');
    mid.copy(u.uLogoHall.value as THREE.Vector3);
    side.set(half, 0, 0).applyMatrix3(m.copy(u.uLogoHallRot.value as THREE.Matrix3).transpose()); // its right end in the hall
    const thick = new THREE.Vector3(0, 0, half * 0.083).applyMatrix3(m);
    const reach = Math.abs(mid.x) + Math.abs(side.x) + Math.abs(thick.x);
    widest = Math.max(widest, reach);
    if (reach > 5) count++;
  } });
  assert.ok(count > 1000 && widest < 7.72, 'the pillars begin at 7.73; the logo comes to ' + widest.toFixed(2));
});

test('Chamber: a long chapter is on its way somewhere: its end is a place its beginning was not', function () {
  // what of each chapter goes with its progress, and how far at least from a twentieth of it to its middle, and on to nineteen twentieths
  const WAYS: Array<[Chapter, string, (c: Chamber) => number, number]> = [
    ['groove', 'the gate comes nearer', function (c) { return n1(c, 'uGateZ'); }, 4],
    ['breakdown', 'the camera climbs', function (c) { return (inside(c).u.uHallPos.value as THREE.Vector3).y; }, 6],
    ['build', 'the light comes down the hall', function (c) { return -v4(c, 'uWin').y; }, 20],
    ['peak', 'the crowd fills the floor', function (c) { return n1(c, 'uCrowd'); }, 0.2],
    ['peak', 'the ruins rise away', function (c) { return n1(c, 'uLift'); }, 0.35],
    ['outro', 'the windows go out', function (c) { return (inside(c).u.uSwell.value as THREE.Vector3).z; }, 0.12],
  ];
  for (const [c, what, of, least] of WAYS) for (const length of [64, 180, 400]) {
    const p = new Player(145), at: number[] = [];
    if (c !== 'groove') p.play('drop', 16);
    let next = 0;
    p.play(c, length, { each: function (into) { if (next < 3 && into >= [0.05, 0.5, 0.95][next] * length) { at.push(of(p.scene)); next++; } } });
    assert.ok(at[1] - at[0] >= least && at[2] - at[1] >= (c === 'outro' ? 0.02 : least), c + ' of ' + length + ' beats: ' + what + ' (' + at.map(function (x) { return x.toFixed(2); }).join(', ') + ')');
  }
});

test('Chamber: the bang is one hit: brightest on the drop\'s first beat, only ever falling, and gone while the drop goes on', function () {
  const p = new Player();
  p.play('build', 12);
  assert.ok(n1(p.scene, 'uBang') < 1e-6, 'none before it');
  let last = 2;
  p.play('drop', 16, { each: function (into) {
    const b = n1(p.scene, 'uBang');
    assert.ok(b <= last, 'it only falls');
    if (into === 0) assert.equal(b, 1);
    if (into > 2) assert.ok(b < 0.01, 'gone by the third beat');
    last = b;
  } });
  p.play('peak', 32, { each: function () { assert.ok(n1(p.scene, 'uBang') < 1e-6, 'and never again without a drop'); } });
});

test('Chamber: the bang is out before the hall can be seen through the gate, however short the drop and whatever comes after it', function () {
  const least = parseFloat((/if \(uBang > ([0-9.]+)\)/.exec(material(inside(new Chamber()).hall).fragmentShader) || ['', 'NaN'])[1]);
  let behind = 0, alight = 0;
  for (const bpm of [90, 174]) for (const short of [0.1, 1, 2]) for (const out of ['intro', 'groove'] as Chapter[]) for (const back of ['breakdown', 'peak', 'outro'] as Chapter[]) for (const stay of [1, 2.1, 4.1]) {
    const p = new Player(bpm);
    const look = function (): void {
      const bang = n1(p.scene, 'uBang');
      if (bang > least) alight++;
      if (worlds(p.scene).hallSide.value !== 2) return;
      behind++;
      assert.ok(bang <= least, 'a drop of ' + short + ', ' + stay + ' of ' + out + ', then ' + back + ': a bang of ' + bang.toFixed(3) + ' behind the gate');
    };
    p.play('drop', short, { length: 16, each: look });
    p.play(out, stay, { length: 32, each: look });
    p.play(back, 2, { length: 32, each: look });
  }
  assert.ok(behind > 100 && alight > 100, 'both were seen: ' + behind + ' frames through the gate, ' + alight + ' with the bang');
});

test('Chamber: the windows light one after another through a build of any length, and the roof is whole again for it', function () {
  for (const length of [2, 16, 64]) {
    const p = new Player();
    p.play('drop', 16);
    p.play('breakdown', 40);
    let lit = 100, cracked = 0;
    p.play('build', length, { each: function (into) {
      const front = v4(p.scene, 'uWin').y;
      assert.ok(front <= lit + 1e-6 && front > -20, 'a front that only comes nearer: ' + front);
      lit = front;
      assert.ok(n1(p.scene, 'uCrack') >= cracked - 1e-6);
      cracked = n1(p.scene, 'uCrack');
      if (into > 0.9 * length && length >= 16) assert.equal(n1(p.scene, 'uOpen'), 0, 'whole before it goes again');
    } });
    if (length >= 16) assert.ok(lit < 0 && cracked > 0.8, length + ' beats: the nearest window (' + lit.toFixed(0) + '), the roof about to go');
  }
});

test('Chamber: a build heard by the microphone, two thirds told when the drop comes, has its last window lit and its roof about to go', function () {
  const p = new Player(), frame = p.frame.bind(p);
  p.play('breakdown', 20, { length: null });
  p.frame = function (c, into, length, dt) { const f = frame(c, into, length, dt); f.story = Object.assign({}, f.story, { p: 0.68 * into / 12, toDrop: null, beatsLeft: null }); return f; };
  p.play('build', 12);
  assert.ok(v4(p.scene, 'uWin').y < 0 && n1(p.scene, 'uCrack') > 0.75, 'the light has come to ' + v4(p.scene, 'uWin').y.toFixed(0) + ', the cracks to ' + n1(p.scene, 'uCrack').toFixed(2));
});

test('Chamber: its exit works from every chapter, and called off it leaves the show where its twin is', function () {
  for (const c of CHAPTERS) {
    const p = new Player(), twin = new Player();
    [p, twin].forEach(function (x) { x.play(c, 10, { length: 64 }); });
    // out to 0.7 and back, against a twin that never left
    p.play(c, 8, { into: 10, length: 64, each: function (into) { const x = (into - 10) / 8; p.move = { own: true, moment: 'break', moveBeats: 8, exit: 1.4 * Math.min(x, 1 - x) } as Partial<Frame>; } });
    twin.play(c, 8, { into: 10, length: 64 });
    p.move = {};
    [p, twin].forEach(function (x) { x.play(c, 12, { into: 18, length: 64 }); });
    for (const k of ['uFlood', 'uBlack', 'uGateZ', 'uLogoS']) assert.ok(Math.abs(n1(p.scene, k) - n1(twin.scene, k)) < 1e-6, c + ': ' + k + ' as before');
    for (const k of ['uRoseAt', 'uWin', 'uCol']) assert.ok(v4(p.scene, k).clone().sub(v4(twin.scene, k)).length() < 1e-6, c + ': ' + k + ' as before');
    // and all the way
    let flood = 0;
    p.play(c, 8, { into: 30, length: 64, each: function (into) {
      p.move = { own: true, moment: 'phrase', moveBeats: 8, exit: Math.min(1, (into - 29.9) / 7.9) } as Partial<Frame>;
      assert.deepEqual(broken(p.scene), [], c);
      const f = n1(p.scene, 'uFlood');
      assert.ok(f >= flood - 1e-9 && f - flood < 0.12, c + ': the light rises evenly');
      flood = f;
    } });
    assert.ok(flood > 0.95, c + ': flooded at the end (' + flood.toFixed(2) + ')');
  }
});

test('Chamber: it comes into its intro out of the dark, into its drop with the bang, and into every other chapter out of its light', function () {
  for (const c of CHAPTERS) {
    const p = new Player();
    p.move = { own: true, moment: 'phrase', moveBeats: 6, arrive: 0 } as Partial<Frame>;
    p.scene.update(p.frame(c, 0, 32));
    assert.ok(Math.abs(n1(p.scene, 'uBlack') - (c === 'intro' ? 0.65 : 1)) < 1e-9, c + ': the hand-over fades it in, so the door is seen from its first frame');
    assert.equal(n1(p.scene, 'uFlood'), c === 'intro' || c === 'drop' ? 0 : 1, c);
    if (c === 'drop') assert.equal(n1(p.scene, 'uBang'), 1, 'the bang is seen whole');
    p.move = { own: true, moment: 'phrase', moveBeats: 6, arrive: 1 } as Partial<Frame>;
    p.scene.update(p.frame(c, 1, 32));
    assert.equal(n1(p.scene, 'uBlack'), 1);
    assert.equal(n1(p.scene, 'uFlood'), 0);
  }
});

test('Chamber: a held outro stays lit and keeps moving, and so does a breakdown of four minutes', function () {
  const p = new Player(140);
  p.play('drop', 16);
  p.play('peak', 20);
  p.play('outro', 16, { length: 16 });
  let rise = n1(p.scene, 'uRise'), pos = n1(p.scene, 'uHScroll');
  for (let minute = 0; minute < 3; minute++) {
    p.play('outro', 140, { into: 16 + 140 * minute, length: 16 });
    assert.ok(n1(p.scene, 'uCandle') > 0.99 && v4(p.scene, 'uWin').x > 0.2, 'candles and windows');
    assert.ok(n1(p.scene, 'uRise') !== rise && n1(p.scene, 'uHScroll') !== pos, 'moving');
    rise = n1(p.scene, 'uRise');
    pos = n1(p.scene, 'uHScroll');
  }
  const q = new Player(140);
  q.play('breakdown', 560, { length: 560, each: function () { assert.deepEqual(broken(q.scene), []); } });
  assert.ok(v4(q.scene, 'uWin').x > 0.9);
});

test('Chamber: the scene\'s own beat count moves nothing: only the music\'s clock does', function () {
  const run = function (beats0: number): string {
    const p = new Player();
    const frame = p.frame.bind(p);
    p.frame = function (c, i, l, d) { const f = frame(c, i, l, d); f.beats += beats0; f.travel += beats0 * 3; return f; };
    p.play('groove', 12, { length: null });
    p.play('drop', 5, { length: 16 });
    const u = inside(p.scene).u;
    return JSON.stringify(Object.keys(u).map(function (k) { return [k, numbers(u[k].value)]; }));
  };
  assert.equal(run(0), run(0.4));
});

const NAN = Number.NaN;
const ROWS: Array<[string, (f: Frame) => void]> = [
  ['dt 0', function (f) { f.dt = 0; }],
  ['a stall', function (f) { f.dt = 0.5; f.audio.beatPos += 40; }],
  ['NaN in the frame', function (f) { f.t = f.beats = f.travel = f.dt = f.variant = NAN; }],
  ['NaN in the sound', function (f) { Object.assign(f.audio, { intensity: NAN, beatPos: NAN, beatPhase: NAN, barPhase: NAN, bpm: NAN, beat: NAN, kick: NAN, high: NAN, dropFlash: NAN }); }],
  ['NaN in the story', function (f) { f.story = Object.assign({}, f.story, { p: NAN, beatsIn: NAN, toDrop: NAN, drops: NAN }); }],
  ['a chapter of no length', function (f) { f.story = Object.assign({}, f.story, { p: 1, beatsIn: 0, beatsLeft: 0, toDrop: 0 }); }],
  ['no tempo, silence', function (f) { Object.assign(f.audio, { bpm: 0, intensity: 0, beat: 0, kick: 0 }); }],
  ['a negative and a huge phrase', function (f) { f.variant = -1e9 - 7; }],
  ['a clock hours in', function (f) { f.t = 4e4; f.audio.beatPos += 1e6; }],
  ['a clock before zero', function (f) { f.audio.beatPos = -3.2; }],
];
const ALL = function (c: Chamber): { [k: string]: number[] } {
  const u = inside(c).u, out: { [k: string]: number[] } = { logo: numbers(inside(c).logo.matrix), fov: [c.camera.fov] };
  Object.keys(u).forEach(function (k) { out[k] = numbers(u[k].value); });
  // some hold a light and a place in one: the light alone, and the turn alone
  out.uShockLight = [out.uShock[1]]; out.uWinLight = [out.uWin[0], out.uWin[2]]; out.uRoseTurn = [out.uRoseAt[2], out.uRoseAt[3]]; out.uColLight = [out.uCol[0]]; out.split = [c.split]; out.bloom = [c.bloom];
  return out;
};

test('Chamber: its patterns count from the drop\'s downbeat, not from the beat clock\'s own start', function () {
  // the same music, its beat clock 5.25 beats further on, as after a drop that fell in the middle of a bar of it
  const run = function (origin: number): unknown {
    const p = new Player(140, 0);
    p.origin = origin;
    p.play('groove', 9, { length: null });
    p.play('build', 7, { length: 16 });
    p.play('drop', 16);
    p.play('peak', 21, { length: 64 });
    return ALL(p.scene);
  };
  const a = run(0) as { [k: string]: number[] }, b = run(5.25) as { [k: string]: number[] };
  for (const k of Object.keys(a)) a[k].forEach(function (x, i) { assert.ok(Math.abs(x - b[k][i]) < 1e-6, k + ': ' + x + ' and ' + b[k][i]); });
});

interface Worlds { corGroup: THREE.Group; hallGroup: THREE.Group; corSide: { value: number }; hallSide: { value: number }; pass: number; here: boolean }
const worlds = function (c: Chamber): Worlds { return c as unknown as Worlds; };
const material = function (o: THREE.Object3D): THREE.ShaderMaterial { return (o as THREE.Mesh).material as THREE.ShaderMaterial; };

test('Chamber: while two worlds are on screen, everything either of them draws asks the gate which side it is on', function () {
  const p = new Player(), w = worlds(p.scene);
  for (const [group, side, what] of [[w.corGroup, w.corSide, 'the corridor'], [w.hallGroup, w.hallSide, 'the hall']] as Array<[THREE.Group, { value: number }, string]>) {
    assert.ok(group.children.length >= 2, what + ' has its things');
    for (const o of group.children) {
      const m = material(o), end = m.fragmentShader.slice(m.fragmentShader.lastIndexOf('void main()'));
      assert.ok(m.uniforms.uSide === side, what + ': ' + o.type + ' ' + o.id + ' knows which side it is on');
      assert.ok(/bool here = ofWorld\(q\);\s*drawn\(\);\s*if \(!here\) discard;/.test(end), what + ': ' + o.type + ' ' + o.id + ' is drawn on its side alone');
    }
  }
  // The world seen through the gate comes from nothing: on the first frame its light still covers all of it, at the end none
  for (const [from, to, outer] of [['groove', 'breakdown', 'cor'], ['groove', 'peak', 'cor'], ['breakdown', 'groove', 'hall'], ['peak', 'intro', 'hall']] as Array<[Chapter, Chapter, string]>) {
    p.enter();
    p.play(from, 12, { length: 32 });
    let first = true, last = 1, cleared = 0;
    p.play(to, 10, { length: 64, each: function () {
      if (w.pass > 0) {
        const veil = v4(p.scene, 'uGate').y;
        assert.equal(w.corSide.value, outer === 'cor' ? 1 : 2);
        assert.equal(w.hallSide.value, outer === 'cor' ? 2 : 1);
        if (first) assert.ok(veil > 0.98, from + ' to ' + to + ': nothing of the other world on the first frame (' + veil.toFixed(3) + ')');
        assert.ok(last - veil < 0.08 && veil <= last + 1e-9, 'it clears evenly');
        first = false; last = veil; cleared = veil;
      } else if (!first) assert.ok(w.corSide.value === 0 && w.hallSide.value === 0, 'and then there is one world');
    } });
    assert.ok(!first && cleared < 0.001, from + ' to ' + to + ': clear at the end');
  }
});

test('Chamber: all that is drawn in either world takes the same last steps, the gate\'s light, its rim, the exit\'s light and the dark, from the one place that has them', function () {
  const c = new Chamber(), w = worlds(c);
  const all: Array<[string, THREE.Object3D, boolean]> = [['the corridor', inside(c).corridor, false], ['the hall', inside(c).hall, false]];
  for (const g of [w.corGroup, w.hallGroup]) for (const o of g.children) all.push([o.type + ' ' + o.id, o, material(o).blending !== THREE.NormalBlending]);
  assert.ok(all.length >= 10);
  for (const [what, o, adds] of all) {
    const text = material(o).fragmentShader;
    assert.ok(/vec3 lastSteps\(vec3 col, vec2 q\) \{\s*if \(uSide > 1\.5\) col = mix\(col, gateLight\(q, uGate\.z\), uGate\.y\) \+ gateRim\(q\) \* uGate\.w;\s*return mix\(col, floodCol\(\), flooded\(\)\) \* uBlack;\s*\}/.test(text), what + ' has the steps, in their order');
    // what is left when the functions themselves are taken out: one call of them, and nothing of any step beside it
    const own = text.replace(/\n(vec3|float) (flooded|floodCol|lastSteps|lastStepsOfLight)\([^)]*\) \{[\s\S]*?\n\}/g, '').replace(/uniform [^;]*;/g, '');
    const calls = own.match(/\blastSteps(OfLight)?\(/g) || [];
    assert.deepEqual(calls, [adds ? 'lastStepsOfLight(' : 'lastSteps('], what + (adds ? ' adds light: as much as the steps leave of it' : ' covers what is behind it: the steps go over it'));
    const alone = /flooded\(|floodCol\(|\buBlack\b|uGate\.[yw]/.exec(own);
    assert.ok(!alone, what + ' does a step of its own: ' + (alone ? own.slice(Math.max(0, alone.index - 60), alone.index + 60) : ''));
    assert.ok(!/gl_FragColor\.rgb|gl_FragColor =/.test(own.slice(own.lastIndexOf('lastSteps')).replace(/^[^;]*;/, '')), what + ': they are the last');
  }
  // so the scene hands down no light that its exit has dimmed already: that would be dimmed twice
  for (const chapter of ['groove', 'peak', 'outro'] as Chapter[]) {
    const p = new Player(), q = new Player();
    q.move = { own: true, moment: 'phrase', moveBeats: 8, exit: 0.7 } as Partial<Frame>;
    for (const x of [p, q]) x.play(chapter, 6, { length: 64 });
    assert.ok(n1(q.scene, 'uFlood') > 0.3);
    for (const k of ['uSparkAmt', 'uDustAmt', 'uMoteAmt']) assert.ok(Math.abs(n1(p.scene, k) - n1(q.scene, k)) < 1e-9, chapter + ': ' + k + ' is ' + n1(q.scene, k) + ' in the exit, ' + n1(p.scene, k) + ' without it');
  }
});

test('Chamber: a candle is mirrored where the picture is the hall\'s floor, and nowhere else', function () {
  const p = new Player(), w = worlds(p.scene), { corridor, hall, logo } = inside(p.scene);
  // each full picture says in its alpha how much of a floor a pixel is
  assert.ok(/gl_FragColor = vec4\(lastSteps\(col, gq\), hit && m < 0\.5 \? 1\.0 : 0\.0\);/.test(material(hall).fragmentShader), 'the hall: its material 0 is the floor');
  assert.ok(/gl_FragColor = vec4\(lastSteps\(col, q\), 0\.0\);/.test(material(corridor).fragmentShader), 'the corridor has no such floor');
  const mirrored = w.hallGroup.children.filter(function (o) { const u = material(o).uniforms.uMirror; return !!u && u.value < 0; });
  assert.equal(mirrored.length, 1);
  const m = material(mirrored[0]);
  assert.deepEqual([m.blending, m.blendSrc, m.blendDst, m.blendSrcAlpha, m.blendDstAlpha], [THREE.CustomBlending, THREE.DstAlphaFactor, THREE.OneFactor, THREE.ZeroFactor, THREE.OneFactor], 'it adds as much light as the picture is floor, and leaves that as it is');
  assert.ok(!m.depthTest && !m.depthWrite && !m.transparent);
  for (const [from, to] of [['groove', 'outro'], ['outro', 'groove'], ['peak', 'outro']] as Array<[Chapter, Chapter]>) {
    p.enter();
    p.play(from, 12, { length: 32 });
    p.play(to, 9, { length: 64, each: function () {
      const at = mirrored[0].renderOrder;
      assert.ok(at > hall.renderOrder && at > corridor.renderOrder, 'after both full pictures');
      for (const o of w.hallGroup.children.concat(w.corGroup.children, logo)) if (o !== mirrored[0]) assert.ok(o.renderOrder > at, 'before ' + o.type + ' ' + o.id + ', whose alpha says something else');
    } });
  }
});

test('Chamber: the page draws a scene into a target that has an alpha: without one the candles would be mirrored on everything', function () {
  const main = readFileSync('src/visualizer/main.ts', 'utf8');
  const calls = Array.from(main.matchAll(/(?<!function )\brenderSlot\((.*)\)/g)).map(function (m) { return m[1]; });
  const targets = Array.from(new Set(calls.join(' ').match(/\brt[A-Z]\w*/g) || []));
  assert.ok(calls.length >= 2 && targets.length > 0, 'where the page draws a scene: ' + calls.join(' | '));
  const plain = new THREE.WebGLRenderTarget(4, 4).texture;
  assert.ok(plain.format === THREE.RGBAFormat && plain.internalFormat === null, 'three gives a target an alpha when it is told nothing of its format');
  const made = new Map(Array.from(main.matchAll(/const (\w+) = new THREE\.WebGLRenderTarget\(\d+, \d+, (\w+|\{[^}]*\})\);/g)).map(function (m) { return [m[1], m[2]]; }));
  const objects = new Map(Array.from(main.matchAll(/const (\w+) = (\{[^}]*\});/g)).map(function (m) { return [m[1], m[2]]; }));
  for (const name of targets) {
    const given = made.get(name) || '', options = given[0] === '{' ? given : objects.get(given);
    assert.ok(options, name + ': how the page makes it');
    const format = /\bformat:\s*([\w.]+)/.exec(options!);
    assert.ok((!format || format[1] === 'THREE.RGBAFormat') && !/\binternalFormat\b/.test(options!), name + ' has red, green, blue and an alpha: ' + options);
  }
  assert.ok(!/\.(format|internalFormat)\s*=[^=]/.test(main), 'and no target is given another format later on');
});

test('Chamber: a passage ends with the gate past every corner of the picture, on a screen of any width', function () {
  // gateHit() of the shader, for the ray through a corner
  const inGate = function (p: Player, x: number, y: number): boolean {
    const r = new THREE.Vector3(x, y, 1).applyMatrix4(p.scene.camera.projectionMatrixInverse), R = inside(p.scene).u.uGateR.value as THREE.Matrix3;
    const o = (inside(p.scene).u.uGateC.value as THREE.Vector3).clone().negate().applyMatrix3(R), d = r.applyMatrix3(R), k = -o.z / d.z;
    let a = Math.abs(o.x + d.x * k), b = Math.abs(o.y + d.y * k);
    if (b > a) { const h = a; a = b; b = h; }
    const e = a * -0.38268343 + b * 0.92387953;
    if (e > 0) a += 2 * e * 0.38268343;
    return k > 0 && a < 4.85;
  };
  for (const [w, h] of [[1920, 1080], [2560, 1080], [3840, 1080]]) for (const [from, to] of [['groove', 'breakdown'], ['breakdown', 'groove'], ['peak', 'groove'], ['groove', 'outro']] as Array<[Chapter, Chapter]>) for (const start of [3, 40, 77]) {
    const p = new Player();
    p.scene.resize(w, h);
    p.time = start;
    p.play(from, 12, { length: 32 });
    let looked = 0;
    p.play(to, 9, { length: 64, each: function () {
      if (worlds(p.scene).pass < 0.97) return;
      looked++;
      for (const x of [-1, 1]) for (const y of [-1, 1]) assert.ok(inGate(p, x, y), w + 'x' + h + ', ' + from + ' to ' + to + ' at ' + worlds(p.scene).pass.toFixed(3) + ': corner ' + x + ',' + y + ' still shows the world we left');
    } });
    assert.ok(looked > 0);
  }
});

test('Chamber: the gate\'s light runs on one clock through a passage, whichever world draws it', function () {
  const text: string[] = [];
  new Chamber().scene.traverse(function (o) { const m = material(o); if (m) text.push(m.fragmentShader); });
  const calls = Array.from(text.join('\n').matchAll(/(?<!vec3 )gateLight\(([^)]*)\)/g)).map(function (m) { return m[1]; });
  assert.ok(calls.length > 4 && calls.every(function (a) { return /, uGate\.z$/.test(a); }), 'every use of it: ' + Array.from(new Set(calls)).join(' | '));
  const p = new Player();
  p.play('groove', 12, { length: null });
  let last = v4(p.scene, 'uGate').z;
  p.play('breakdown', 9, { length: 32, each: function () {
    const z = v4(p.scene, 'uGate').z, step = ((z - last) % 1 + 1) % 1;
    assert.ok(step < 0.2, 'no jump (' + step.toFixed(2) + ')');
    last = z;
  } });
});

test('Chamber: what is decided for a whole thing is decided by its middle, never corner by corner', function () {
  let seen = 0;
  new Chamber().scene.traverse(function (o) {
    const m = material(o), g = (o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry | undefined;
    if (!m || !g || !g.isInstancedBufferGeometry) return;
    seen++;
    const main = m.vertexShader.slice(m.vertexShader.lastIndexOf('void main()'));
    // where the instance's own shape comes in: its corner on a quad, or its vertex on a solid
    const shape = Math.min.apply(null, [main.search(/aCorner/), main.search(/q \* size/), main.search(/pPlace\(q, foot, size\)/)].filter(function (i) { return i >= 0; }));
    assert.ok(shape < Infinity);
    assert.ok(!/\bsize\s*[*+]?=/.test(main.slice(shape)), 'its size is settled before its shape comes in:' + main.slice(shape, shape + 300));
    const thrown = /gl_Position = ([^?;]*)\?/.exec(main);
    assert.ok(thrown, 'it can be thrown away whole');
    assert.ok(/^[\s()]*(size < [0-9.e-]+|h\.w < 0\.2 \|\| t\.w < 0\.2)( \|\| mv\.z > -5\.0)?[\s()]*$/.test(thrown![1]), 'by what all its corners share: ' + thrown![1]);
  });
  assert.ok(seen >= 5, 'sparks, stones, people, candles and their reflections: ' + seen);
});

test('Chamber: no shader divides by a length that can be nothing', function () {
  new Chamber().scene.traverse(function (o) {
    const m = material(o);
    // (pc is a fixed point in the corridor's wall, seven from its middle)
    if (m) for (const text of [m.vertexShader, m.fragmentShader].map(function (x) { return x.replace('/ length(pc)', ''); })) assert.ok(!/\/ *(dot|length)\(/.test(text), 'a bare division by dot() or length(): ' + (/.*\/ *(dot|length)\(.*/.exec(text) || [''])[0]);
  });
});

test('Chamber: it is on its way from its second frame on, entered or brought back', function () {
  const bays = function (p: Player): number { return (p.scene as unknown as { pos: number }).pos; }; // (the way itself, without the beat's shove)
  const p = new Player(150, 0.2);
  for (const how of ['entered', 'brought back']) {
    if (how === 'brought back') { p.time += 30; p.count += 1800; p.last = null; } else p.enter();
    p.scene.update(p.frame('groove', 0, null));
    const first = bays(p);
    p.beat += 0.04; p.time += DT;
    p.scene.update(p.frame('groove', 0.04, null));
    assert.ok(bays(p) - first > 0.03, how + ': the second frame has come on by ' + (bays(p) - first).toFixed(3) + ' of a beat\'s 0.04');
  }
});

test('Chamber: a DJ loops the end of a build, the drop, the door: nothing goes back, nothing piles up, one bang is one bang', function () {
  for (const [length, loop] of [[32, 2], [32, 4], [8, 4], [2, 2], [16, 1]]) {
    const p = new Player();
    p.play('outro', 6, { length: 16 });
    p.play('build', length);
    let front = v4(p.scene, 'uWin').y, crack = n1(p.scene, 'uCrack');
    for (let i = 0; i < 8; i++) p.play('build', loop, { into: length - loop, length, each: function () {
      assert.ok(v4(p.scene, 'uWin').y <= front + 1e-6 && n1(p.scene, 'uCrack') >= crack - 1e-6, length + ' beats, the last ' + loop + ' again: the windows stay lit, the roof stays cracked');
      front = v4(p.scene, 'uWin').y; crack = n1(p.scene, 'uCrack');
    } });
    assert.ok(front > -20 && crack <= 1);
  }
  const q = new Player();
  q.play('build', 8);
  q.play('drop', 4, { length: 16 });
  q.play('drop', 12, { into: 4, length: 16 });
  for (const loop of [16, 4, 4, 1, 1]) q.play('drop', loop, { into: 0, length: 16, each: function () { assert.ok(n1(q.scene, 'uBang') < 0.01, 'no second bang in the loop'); assert.ok(n1(q.scene, 'uOpen') === 1, 'the roof stays off'); } });
  const d = new Player();
  d.play('intro', 28, { length: 32 });
  let open = v4(d.scene, 'uDoor').y;
  for (let i = 0; i < 4; i++) d.play('intro', 4, { into: 24, length: 32, each: function () { assert.ok(v4(d.scene, 'uDoor').y >= open - 1e-6, 'the door does not shut again'); open = v4(d.scene, 'uDoor').y; } });
  // a real jump back is followed
  const j = new Player();
  j.play('build', 30, { length: 32 });
  j.play('build', 6, { into: 2, length: 32 });
  assert.ok(n1(j.scene, 'uCrack') < 0.3 && v4(j.scene, 'uWin').y > 40, 'back at the start of the build');
});

// the most a value may move in one frame, as a share of its whole range (a passage and a bar's look are quick, not a cut;
// the shaft beats with the kick, and the wave of light begins on the bar)
const STEPS: Array<[string, number, number]> = [['uCorPos', 4, 0.03], ['uHallPos', 24, 0.05], ['uCorRot', 2, 0.03], ['uHallRot', 2, 0.03], ['uLogoS', 7.2, 0.05], ['uLogoLight', 1.2, 0.05], ['uInlay', 1, 0.05],
  ['uLive', 1, 0.06], ['uSparkAmt', 3, 0.35], ['uDustAmt', 1, 0.11], ['uBeamAmt', 3, 0.35], ['uCrack', 1, 0.12], ['uCandle', 1, 0.05], ['uCrowd', 1, 0.05], ['uAir', 1, 0.05], ['uSides', 1, 0.08], ['uDance', 1, 0.05],
  ['uGA', 1.8, 0.05], ['uGB', 1.8, 0.05], ['uGC', 1.8, 0.05], ['uOpen', 1, 0.12], ['uEdgeCol', 1.8, 0.05], ['uHazeCol', 1.8, 0.05], ['uPortalCol', 1.8, 0.05], ['uHot', 1, 0.08], ['uShockLight', 1, 0.36], ['uWinLight', 1, 0.08], ['uRoseTurn', 2, 0.05], ['uHScroll', 10, 0.08], ['uColLight', 1, 0.2], ['uBlack', 1, 0.05], ['uSpot', 1, 0.12], ['split', 1, 0.05], ['bloom', 1, 0.05], ['uFly', 1, 0.05], ['uLift', 1, 0.05], ['uGrit', 1, 0.05], ['fov', 40, 0.15]];

test('Chamber: what is on screen goes from where it is when the chapter changes: only the drop cuts', function () {
  const worst: { [k: string]: [number, string] } = {}; // of each value: its longest step, and where
  for (const from of CHAPTERS) for (const to of CHAPTERS) {
    if (from === to || to === 'drop') continue;
    const p = new Player();
    p.play('drop', 16);
    if (from !== 'drop') p.play(from, 27.4, { length: 32 });
    let was = ALL(p.scene), hall = inside(p.scene).hall.visible, corridor = inside(p.scene).corridor.visible;
    p.play(to, 20, { length: 64, into: 1, each: function () {
      const now = ALL(p.scene), s = inside(p.scene);
      for (const [k, range, most] of STEPS) {
        // a world that was not drawn the frame before may stand wherever it likes
        const ofHall = /Hall|uAir|uSides|uDance|uCrack|uCandle|uCrowd|uG|uOpen|uFly|uLift|uShock|uWin|uRose|uHScroll|uCol|uSpot/.test(k), ofCor = /Cor|uLive|uSpark|uDust|uBeamAmt/.test(k);
        if (!(ofHall && !hall) && !(ofCor && !corridor)) {
          const d = Math.max.apply(null, now[k].map(function (x, i) { const d = Math.abs(x - was[k][i]); return (k === 'uHScroll' ? Math.min(d, 1200 - d) : d) / range; }));
          if (!worst[k] || d > worst[k][0]) worst[k] = [d, from + ' to ' + to];
        }
      }
      was = now; hall = s.hall.visible; corridor = s.corridor.visible;
    } });
  }
  assert.deepEqual(STEPS.filter(function (r) { return worst[r[0]][0] > r[2]; }).map(function (r) { return r[0] + ' jumps by ' + worst[r[0]][0].toFixed(3) + ' of its range, ' + worst[r[0]][1]; }), []);
});

test('Chamber: nothing it shows is switched by the first or the last frame of its own exit and entrance', function () {
  // (the sparks and the motes beat with the kick)
  const TABLE: Array<[string, number]> = [['uFlood', 0.12], ['uBlack', 0.05], ['uSparkAmt', 0.75], ['uMoteAmt', 0.5], ['uDustAmt', 0.12], ['uInHall', 0.12], ['uLogoS', 0.3], ['fov', 4], ['split', 0.05], ['bloom', 0.05]];
  for (const c of CHAPTERS) for (const side of ['exit', 'arrive'] as Array<'exit' | 'arrive'>) {
    const p = new Player();
    p.play(c, side === 'exit' ? 9 : 0.2, { length: 64, each: function () { if (side === 'arrive') p.move = { own: true, moment: 'phrase', moveBeats: 6, arrive: 0 } as Partial<Frame>; } });
    let was = ALL(p.scene);
    const from = side === 'exit' ? 9 : 0.2;
    // before it, through it, and after it: a called-off exit and a finished entrance end with the move gone from the frame
    p.play(c, 12, { into: from, length: 64, each: function (into) {
      const now = ALL(p.scene);
      for (const [k, most] of TABLE) now[k].forEach(function (x, i) { assert.ok(Math.abs(x - was[k][i]) <= most, c + ', ' + side + ' at ' + (into - from).toFixed(2) + ': ' + k + ' goes from ' + was[k][i].toFixed(3) + ' to ' + x.toFixed(3)); });
      was = now;
      const b = into - from - 1, x = side === 'exit' ? Math.max(0, 0.9 - Math.abs(b - 4) / 4) : Math.min(1, Math.max(0, b / 6));
      p.move = b < 0 && side === 'exit' || b > 8.5 ? {} : { own: true, moment: 'phrase', moveBeats: side === 'exit' ? 8 : 6, [side]: x } as Partial<Frame>;
    } });
  }
});

test('Chamber: a loop on the deck takes the beat count back: what moves with the beat goes on, on the beat', function () {
  const jump = function (c: Chapter, loop: number, each: (p: Player) => void): void {
    const p = new Player(140, 0);
    if (c !== 'groove') p.play('drop', 16);
    p.play(c, 24, { length: 64 });
    for (let i = 0; i < 10; i++) { // the last beats again and again: the count of beats goes back with them
      p.beat -= loop;
      p.play(c, loop, { into: 24 - loop, length: 64, each: function () { each(p); } });
    }
  };
  for (const loop of [1, 2, 4, 16]) {
    let way = NaN, turn = NaN, sweep: number[][] = [], ring = NaN;
    jump('peak', loop, function (p) {
      const u = inside(p.scene).u, at = v4(p.scene, 'uRoseAt'), now = n1(p.scene, 'uHScroll');
      const beams = (u.uBeamO.value as THREE.Vector4[]).map(function (o, i) { const d = (u.uBeamD.value as THREE.Vector4[])[i]; return [o.x, o.z, d.x, d.y, d.z]; });
      const r = (inside(p.scene) as unknown as { rings: THREE.InstancedMesh }).rings, m = new THREE.Matrix4();
      r.getMatrixAt(1, m);
      const spin = m.elements[0] / Math.hypot(m.elements[0], m.elements[1], m.elements[2]);
      if (way === way) {
        assert.ok(((now - way) % 1200 + 1200) % 1200 < 1.2, loop + ' beats: the hall goes on (' + (now - way).toFixed(2) + ')');
        assert.ok(Math.abs(Math.atan2(at.w, at.z) - turn) < 0.2 || Math.abs(Math.atan2(at.w, at.z) - turn) > 6, loop + ' beats: the rose');
        assert.ok(Math.abs(spin - ring) < 0.25, loop + ' beats: the rings (' + Math.abs(spin - ring).toFixed(2) + ')');
        // each window's beam, found again by where the window has moved to
        for (const b of beams) for (const w of sweep) if (b[0] === w[0] && Math.abs(b[1] - w[1]) < 2) assert.ok(Math.hypot(b[2] - w[2], b[3] - w[3], b[4] - w[4]) < 0.2, loop + ' beats: the beams');
      }
      way = now; turn = Math.atan2(at.w, at.z); ring = spin; sweep = beams;
    });
    let last = NaN, off = 0;
    jump('groove', loop, function (p) {
      const now = n1(p.scene, 'uScroll') / 4.5 - 0.5, step = last === last ? ((now - last) % 32 + 32) % 32 : 0;
      assert.ok(step < 1, loop + ' beats: the corridor never runs back (' + step.toFixed(2) + ')');
      if (last === last && Math.floor(last + step) !== Math.floor(last)) off = Math.max(off, Math.abs(p.beat - Math.round(p.beat)));
      last = last === last ? last + step : now;
    });
    assert.ok(off < 0.06, loop + ' beats looped in the groove: the rings stay on the beat (' + off.toFixed(3) + ')');
  }
});

test('Chamber: a drop of two beats leaves nothing hanging: what it lit dies away in the breakdown after it', function () {
  const p = new Player();
  p.play('build', 8);
  p.play('drop', 2, { length: 2 });
  let hot = n1(p.scene, 'uHot'), wave = numbers(inside(p.scene).u.uShock.value)[1];
  assert.ok(hot > 0.1 && wave > 0.1);
  p.play('breakdown', 12, { length: 32, each: function () {
    const h = n1(p.scene, 'uHot'), w = numbers(inside(p.scene).u.uShock.value)[1];
    assert.ok(h <= hot + 1e-9 && hot - h < 0.05 && w <= wave + 1e-9 && wave - w < 0.05, 'no cut in it');
    hot = h; wave = w;
  } });
  assert.ok(hot < 0.01 && wave < 0.01);
});

test('Chamber: a scene the director brings back without entering it shows what a fresh one shows', function () {
  for (const before of ['peak', 'intro', 'build'] as Chapter[]) for (const c of CHAPTERS) {
    for (const [how, unseen] of [['one frame unseen', 1], ['a minute unseen', 3600], ['entered on the very next frame', 0]] as Array<[string, number]>) {
      const old = new Player(), fresh = new Player();
      old.play(before, 11.3, { length: 32 });
      if (!unseen) { old.scene.enter(); inside(old.scene).route = 0; }
      // the same frames for both; the story is not at its start, so it says nothing of a new visit
      const time = old.time + unseen * DT, count = old.count + unseen;
      [old, fresh].forEach(function (p) { p.beat = 200.1; p.time = time; p.count = count; p.drops = 0; p.last = 'groove'; });
      [old, fresh].forEach(function (p) { p.play(c, 3, { length: 32 }); });
      const a = ALL(old.scene), b = ALL(fresh.scene);
      assert.deepEqual(Object.keys(a).filter(function (k) { return a[k].some(function (x, i) { return Math.abs(x - b[k][i]) > 1e-6; }); }), [], before + ', ' + how + ', then ' + c);
    }
  }
});

test('Chamber: a page that stood still goes on where it was, in every chapter: the hall, its windows and its people stand where they stood', function () {
  // What a new visit begins again, how far it runs before it comes round, and the most it may go on over the stall (the
  // shove of a beat in the hall and in the corridor, a tenth of a second of what drifts)
  const PLACES: Array<[string, number, number]> = [['uHScroll', 1200, 2], ['uScroll', 144, 2], ['uSparkZ', 600, 3], ['uFall', 3040, 2], ['uRise', 3200, 0.3], ['uBeamRot', 2 * Math.PI, 0.1]];
  let stalls = 0;
  for (const c of CHAPTERS) for (const at of [2.5, 9.3, 40.7]) for (const [seconds, source] of [[0.7, 'microphone'], [1, 'microphone'], [1, 'decks'], [8, 'decks']] as Array<[number, string]>) {
    const p = new Player(140), length = c === 'drop' ? 16 : 128;
    // what the page makes of it: the frame's dt is clamped, the microphone's beat goes on by that much, a deck's by all of it
    const dt = Math.min(0.5, seconds), beats = (source === 'decks' ? seconds : dt) * p.bpm / 60;
    if (at + beats > length) continue;
    if (c === 'peak' || c === 'outro') p.play('drop', 16);
    p.play(c, at, { length });
    const was = ALL(p.scene), s = inside(p.scene), here = s.here, what = c + ', ' + seconds + ' s at beat ' + at + ' (' + source + ')';
    p.time += seconds;
    p.beat += beats;
    p.scene.update(p.frame(c, at + beats, length, dt));
    const now = ALL(p.scene);
    for (const [k, round, most] of PLACES) {
      const on = Math.abs(now[k][0] - was[k][0]), gone = Math.min(on, round - on);
      assert.ok(gone <= most, what + ': ' + k + ' goes from ' + was[k][0].toFixed(2) + ' to ' + now[k][0].toFixed(2));
    }
    // the rest glides as in any other frame, for the tenth of a second it is given (six frames); the cameras' slow sway goes by the time
    for (const [k, range, most] of STEPS) {
      if (k === 'uHScroll') continue;
      const d = Math.max.apply(null, now[k].map(function (x, i) { return Math.abs(x - was[k][i]); })) / range;
      assert.ok(d <= 6 * most + (/^u(Cor|Hall)(Pos|Rot)$/.test(k) ? 0.05 * seconds : 0), what + ': ' + k + ' jumps by ' + d.toFixed(3) + ' of its range');
    }
    assert.ok(s.here === here && s.pass === 0, what + ': in the world it was in');
    stalls++;
  }
  assert.ok(stalls > 70, stalls + ' stalls');
});

test('Chamber: whatever goes by with the hall or the corridor comes round without a seam: its length divides the period', function () {
  const c = new Chamber(), text: string[] = [];
  c.scene.traverse(function (o) { const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined; if (m) text.push(m.vertexShader, m.fragmentShader); });
  const all = Array.from(new Set(text)).join('\n');
  for (const [scroll, period, least] of [['uHScroll', 1200, 7], ['uScroll', 144, 1]] as Array<[string, number, number]>) {
    // mod(<something> - uHScroll <something>, <length>)
    const lengths = Array.from(all.matchAll(new RegExp('mod\\([^;]*?\\b' + scroll + '\\b[^;,]*, ([0-9.]+|BAY)\\)', 'g'))).map(function (m) { return m[1] === 'BAY' ? 10 : Number(m[1]); });
    assert.ok(lengths.length >= least, scroll + ': found ' + lengths.join(' '));
    for (const l of lengths) assert.ok(Math.abs(period / l - Math.round(period / l)) < 1e-9, scroll + ': ' + l + ' into ' + period);
  }
  // what falls and what rises comes round at a whole number of its heights, at every pace a mote or a candle has
  for (const [name, wrap, height] of [['uFall', 3040, 38], ['uRise', 3200, 40]] as Array<[string, number, number]>) {
    assert.ok(new RegExp(name + ' \\* \\([0-9.]+ \\+ floor\\(aRand\\.w \\* [0-9.]+\\) / 8\\.0\\)').test(all), name + ' runs at eighths');
    for (let e = 4; e < 14; e++) assert.equal(wrap * e / 8 % height, 0, name + ' at ' + e + ' eighths');
  }
  // and the scroll does come round there
  const p = new Player(150);
  let most = 0;
  p.play('peak', 480, { length: null, each: function () { most = Math.max(most, n1(p.scene, 'uHScroll')); } });
  assert.ok(most > 1190 && most < 1200, 'the hall comes round at 1200 (' + most.toFixed(0) + ')');
});

test('Chamber: whatever one frame holds, no number breaks, in it or after it', function () {
  const p = new Player();
  for (const [what, bend] of ROWS) for (const c of CHAPTERS) {
    p.enter();
    p.play(c, 2, { length: 32 });
    const f = p.frame(c, 2, 32);
    f.audio = Object.assign({}, f.audio);
    bend(f);
    p.scene.update(f);
    assert.deepEqual(broken(p.scene), [], what + ' in ' + c);
    p.play(c, 1, { into: 2, length: 32 });
    assert.deepEqual(broken(p.scene), [], 'after ' + what + ' in ' + c);
  }
});

test('Chamber: its people: eight, fine and light, each with the same points in three poses, on their feet, and the candle in their hand', function () {
  const raw = gunzipSync(readFileSync('live/chamber/people.bin.gz')), file = new Packed(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
  const hands = file.numbers('hands');
  assert.equal(hands.length, 24);
  for (const lod of ['near', 'far']) for (let i = 0; i < 8; i++) {
    const at = lod + i, poses = [0, 1, 2].map(function (k) { return file.numbers(at + '.p' + k); }), n = poses[0].length / 4, tops: number[] = [];
    let reach = Infinity;
    poses.forEach(function (p, k) {
      assert.equal(p.length, n * 4, at + ': as many points in every pose');
      assert.equal(file.numbers(at + '.n' + k).length, n * 4, at + ': and a normal for each');
      let low = Infinity, top = -Infinity;
      for (let v = 0; v < n; v++) {
        const y = p[v * 4 + 1] / 12000;
        low = Math.min(low, y); top = Math.max(top, y);
        if (k === 1) reach = Math.min(reach, Math.hypot(p[v * 4] / 12000 - hands[i * 3], y - hands[i * 3 + 1], p[v * 4 + 2] / 12000 - hands[i * 3 + 2]));
      }
      assert.ok(Math.abs(low) < 0.03, at + ' stands on the floor: ' + low);
      tops.push(top);
    });
    assert.ok(tops[0] > 1.5 && tops[0] < 2, at + ' is as tall as people are: ' + tops[0]);
    assert.ok(tops[2] >= tops[0], at + ': the arms go up');
    assert.ok(reach < 0.08, at + ': the hand that holds the candle is where the candle is: ' + reach);
    const faces = file.numbers(at + '.i');
    assert.ok(faces.length / 3 > (lod === 'near' ? 3000 : 800) && faces.every(function (v) { return v < n; }), at + ': its faces');
  }
});

test('Chamber: the crowd walks in as the floor fills, and goes where it stands: on its way out nobody moves to the side', function () {
  const p = new Player(), all: number[][] = [];
  const each = function (): void { all.push([n1(p.scene, 'uCrowd'), n1(p.scene, 'uStand')]); };
  p.play('peak', 40, { length: 64, each });
  const full = all[all.length - 1][0], came = all.length;
  const off = all.filter(function (a) { return a[0] > 0.01 && Math.abs(a[0] - a[1]) > 0.02; });
  assert.ok(full > 0.6 && !off.length, 'as they come their place is as far as there are of them: ' + full + ', ' + off.length + ' of ' + came + ' frames, ' + off[0]);
  p.play('breakdown', 16, { length: 32, each });
  const out = all.slice(came), going = out.filter(function (a) { return a[0] > 0.01 && a[0] < 0.9 * full; });
  assert.ok(going.length > 3 && out[out.length - 1][0] <= 0.01, 'they go within the breakdown: ' + going.length + ' frames');
  assert.ok(going.every(function (a) { return a[1] >= full; }), 'they stand where they stood');
  assert.equal(out[out.length - 1][1], 0, 'and the next time they walk in again');
});

test('Chamber: everyone of the crowd is drawn once: with all their points near us, light far off; and nobody where there is no crowd', function () {
  const p = new Player(), crowd = (p.scene as unknown as { crowd: THREE.Mesh[] }).crowd;
  const drawn = function (m: THREE.Mesh): number { return m.visible ? (m.geometry as THREE.InstancedBufferGeometry).instanceCount : 0; };
  let full = 0;
  p.play('breakdown', 3, { length: 32 });
  assert.equal(crowd.reduce(function (n, m) { return n + drawn(m); }, 0), 0);
  p.play('peak', 40, { length: 64, each: function () {
    const who = new Set<string>(), at = n1(p.scene, 'uHScroll');
    crowd.forEach(function (m, k) {
      const a = m.geometry.getAttribute('aRand');
      for (let i = 0; i < drawn(m); i++) {
        who.add([a.getX(i), a.getY(i), a.getZ(i), a.getW(i)].join());
        const ahead = (((a.getY(i) * 60 - at) % 60) + 60) % 60;
        assert.equal(ahead < 15, k < 8, 'one ' + ahead.toFixed(1) + ' ahead is drawn ' + (k < 8 ? 'fine' : 'light'));
      }
    });
    if (n1(p.scene, 'uCrowd') > 0.01) { full++; assert.equal(who.size, 900); } else assert.equal(who.size, 0);
  } });
  assert.ok(full > 500, 'and there was a crowd in ' + full + ' frames');
});
