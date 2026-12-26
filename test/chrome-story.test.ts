// Chrome tells one track's story (src/visualizer/scenes/chrome.ts). What has to hold whatever the music does:
//  - any chapter can follow any other at any moment: nothing jumps but the drop, every value stays between the
//    picture before and the chapter's own, and after a few beats the chapter's own picture is there exactly;
//  - over the floor and under it are one hall: the picture is turned over only when the camera is right at the surface;
//  - the logo is upright and reads from left to right in every chapter, small through the story, as wide as the screen
//    on the drop;
//  - a chapter can be held for minutes, looped, or last two beats, and something moves on every kick;
//  - what falls on a bar falls on the music's bar, also when the drop starts the count anew.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { AT_REST, Frame, PALETTES } from '../src/visualizer/scene';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';
import { GREAT, Hero, left, NB, NG, Pose, poseFor } from '../src/visualizer/scenes/chrome';
import { BASE, BEAT, Cdj, MAP, ms, named, Rig } from './cdj';

const FLOOR_Y = -2.0;
type V4 = { value: THREE.Vector4 };
interface Inside {
  shown: Pose; want: Pose; held: Pose; seed: number; logoRig: THREE.Group; prog: Int8Array; amt: Float32Array; turnLen: number; breath: number;
  S: {
    uBeamA: { value: THREE.Vector4[] }; uBeamL: { value: THREE.Vector3[] }; uRip: { value: THREE.Vector4[] }; uDoor: { value: Float32Array };
    uLens: { value: THREE.Vector3 }; uThrough: { value: number }; uSide: { value: number }; uRay: V4; uSparkAge: { value: number }; uGateTravel: { value: number };
  };
}
const inside = function (h: Hero): Inside { return h as unknown as Inside; };

/** Chrome made and entered on a fixed random sequence: two of them are the same show. */
function make(seed = 0): Hero {
  const r = Math.random;
  let s = 12345;
  Math.random = function () { s = (s * 16807) % 2147483647; return s / 2147483647; };
  try {
    const h = new Hero();
    h.resize(1920, 1080);
    h.enter();
    inside(h).seed = seed;
    return h;
  } finally {
    Math.random = r;
  }
}

const COLORS = { a: new THREE.Color(PALETTES[2].a), b: new THREE.Color(PALETTES[2].b), c: new THREE.Color(PALETTES[2].c) };
const quiet = function (c: Chapter): boolean { return c === 'breakdown' || c === 'build'; };

/** Plays a track to a Chrome, frame by frame: the chapters one after the other, on the music's clock. */
class Player {
  beat = 0;               // the free-running beat
  origin = 0;             // where the count of bars and phrases starts (a live drop starts it anew)
  t = 0;
  private from: Chapter | null = null;
  private chapter: Chapter | null = null;
  private drops = 0;
  private lastIndex = NaN;
  private energy = -1;    // the detector's intensity: it takes a few beats to follow the music
  constructor(public h: Hero, public bpm = 138, beat = 0) { this.beat = beat; }
  /** One frame of a chapter, `inn` beats into it and `p` of the way through (dt seconds after the last one). */
  frame(c: Chapter, inn: number, p: number, dt = 1 / 60, over: Partial<Story> = {}): Frame {
    const entered = c !== this.chapter;
    if (entered) { this.from = this.chapter; this.chapter = c; if (c === 'drop') this.drops++; }
    const bp = this.beat, count = bp - this.origin, bi = Math.floor(count), fb = count - bi;
    const onBeat = bi !== this.lastIndex;
    this.lastIndex = bi;
    const q = quiet(c);
    this.energy = this.energy < 0 ? (q ? 0.15 : 0.9) : this.energy + ((q ? 0.15 : 0.9) - this.energy) * (1 - Math.exp(-dt * 1.2));
    const audio = {
      time: 100 + this.t, dt, bpm: this.bpm, beatPos: bp, beatPhase: fb, beatIndex: bi, beatInBar: ((bi % 4) + 4) % 4, barPhase: (((bi % 4) + 4) % 4 + fb) / 4,
      beat: Math.exp(-fb * 5), kick: q ? 0 : Math.exp(-fb * 8), bass: 0.5, mid: 0.5, high: 0.5, level: 0.5, intensity: this.energy,
      dropFlash: c === 'drop' ? Math.exp(-inn / 1.6) : 0, micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: q,
      onBeat, onKick: onBeat && !q, onBar: onBeat && ((bi % 4) + 4) % 4 === 0, onPhrase: onBeat && ((bi % 16) + 16) % 16 === 0, onDrop: c === 'drop' && entered, onBreakdown: false,
    } as unknown as AudioFrame;
    const story: Story = Object.assign({}, STORY_AT_REST, { chapter: c, p, beatsIn: inn, drops: this.drops, entered, from: this.from }, over);
    const f = Object.assign({ audio, t: this.t, beats: bp, travel: 3 + bp, dt, colors: COLORS, variant: Math.floor(count / 16), story }, AT_REST) as Frame;
    this.beat += dt * this.bpm / 60;
    this.t += dt;
    return f;
  }
  /** `beats` of a chapter, from its start; `each` after every frame. */
  play(c: Chapter, beats: number, each?: (f: Frame) => void, len = beats, over: (inn: number) => Partial<Story> = function () { return {}; }): void {
    const start = this.beat;
    while (this.beat - start < beats - 1e-9) {
      const inn = this.beat - start;
      const f = this.frame(c, inn, Math.min(1, inn / len), 1 / 60, over(inn));
      this.h.update(f);
      if (each) each(f);
    }
  }
}

function numbers(v: unknown, out: number[]): void {
  if (typeof v === 'number') out.push(v);
  else if (v instanceof Float32Array) v.forEach(function (x) { out.push(x); });
  else if (Array.isArray(v)) v.forEach(function (x) { numbers(x, out); });
  else if (v && typeof (v as { toArray?: unknown }).toArray === 'function') out.push.apply(out, (v as { toArray(): number[] }).toArray());
}
/** Every number the scene drives. */
function all(h: Hero): number[] {
  const out: number[] = [];
  const S = (h as unknown as { S: { [name: string]: { value: unknown } } }).S;
  Object.keys(S).forEach(function (k) { numbers(S[k].value, out); });
  numbers(h.camera.position, out); numbers(h.camera.quaternion, out); numbers(h.camera.projectionMatrix, out); out.push(h.bloom);
  return out;
}
const finite = function (h: Hero, what: string): void { all(h).forEach(function (n, i) { if (!Number.isFinite(n)) assert.fail(what + ': value ' + i + ' is ' + n); }); };

/** Where a point of the logo (in its own space) is on the screen, -1..1 both ways. */
function onScreen(h: Hero, x: number, y: number, z = 0.5): THREE.Vector3 {
  h.camera.updateMatrixWorld();
  return new THREE.Vector3(x, y, z).applyMatrix4(inside(h).logoRig.matrix).applyMatrix4(h.camera.matrixWorldInverse).applyMatrix4(h.camera.projectionMatrix);
}
/** The camera's height over the floor in the story's own terms: below zero under the floor. */
const height = function (h: Hero): number { return (h.camera.position.y - FLOOR_Y) * inside(h).S.uSide.value; };
const KEYS = Object.keys(poseFor(STORY_AT_REST, 0, {} as Pose)) as Array<keyof Pose>;

test('every chapter has a whole picture at any length: early, late, held for hours, with no drop known or one a hair away', function () {
  CHAPTERS.forEach(function (c) {
    [0, 0.3, 7, 129, 5000].forEach(function (b) {
      [0, 0.5, 1].forEach(function (p) {
        [null, 0, 0.5, 64].forEach(function (toDrop) {
          [0, 1, 2, 9].forEach(function (drops) {
            const q = poseFor(Object.assign({}, STORY_AT_REST, { chapter: c, beatsIn: b, p, toDrop, drops }), 3, {} as Pose);
            KEYS.forEach(function (k) { assert.ok(Number.isFinite(q[k]), c + ' ' + b + ' beats in: ' + k + ' is ' + q[k]); });
            assert.ok(q.camH > 0.5 && q.dist > 9 && q.dist < 21, c + ': the camera inside the hall: ' + q.camH + ', ' + q.dist);
            assert.ok(q.hall >= 0 && q.ring >= 0 && q.studio > 0 && q.haze > 0 && q.fog > 0 && q.chop >= 0 && q.logoS > 0.4 && q.logoY >= 0, c + ': no light below nothing');
          });
        });
      });
    });
  });
});

test('a long chapter goes somewhere: early, in the middle and late it stands at three different places', function () {
  const at = function (c: Chapter, p: number, len = 160): Pose { return poseFor(Object.assign({}, STORY_AT_REST, { chapter: c, p, beatsIn: p * len, drops: 1 }), 0, {} as Pose); };
  const apart = function (c: Chapter, key: keyof Pose, least: number): void {
    const v = [0.06, 0.5, 0.94].map(function (p) { return at(c, p)[key]; });
    assert.ok(Math.abs(v[1] - v[0]) > least && Math.abs(v[2] - v[1]) > least && (v[1] - v[0]) * (v[2] - v[1]) > 0, c + ': ' + key + ' goes one way: ' + v.map(function (x) { return x.toFixed(2); }).join(', '));
  };
  apart('breakdown', 'camH', 1.5); apart('breakdown', 'logoY', 1.5); apart('breakdown', 'yaw', 0.2);
  apart('build', 'camH', 1.5); apart('build', 'lock', 6);
  apart('groove', 'rise', 0.3); apart('groove', 'dist', 0.8); apart('groove', 'lasers', 0.15);
  apart('peak', 'ballS', 0.1);
  // the build takes up where the breakdown ends, and ends right under the surface
  assert.ok(Math.abs(at('breakdown', 1).camH - at('build', 0).camH) < 0.8 && Math.abs(at('breakdown', 1).logoY - at('build', 0).logoY) < 0.5);
  assert.ok(at('build', 1).camH < 2.6);
});

test('any chapter can follow any other: every value stays between the picture before and the chapter\'s own, and ends on it exactly', function () {
  CHAPTERS.forEach(function (a) {
    CHAPTERS.forEach(function (b) {
      const h = make(), p = new Player(h), I = inside(h), what = a + ' to ' + b;
      p.play(a, 9.4, undefined, 32);
      const before = Object.assign({}, I.shown);
      let cam = height(h), logo = I.logoRig.matrix.elements[13], worst = 0;
      let k = 0;
      p.play(b, 14, function () {
        finite(h, what);
        KEYS.forEach(function (key) {
          const lo = Math.min(I.held[key], I.want[key]) - 1e-9, hi = Math.max(I.held[key], I.want[key]) + 1e-9;
          assert.ok(I.shown[key] >= lo && I.shown[key] <= hi, what + ': ' + key + ' is ' + I.shown[key] + ', outside ' + lo + ' to ' + hi);
        });
        if (k === 0 && a !== b) KEYS.forEach(function (key) { assert.ok(Math.abs(I.shown[key] - before[key]) < 1e-9, what + ': ' + key + ' jumps on the first frame'); });
        // the camera and the logo glide (on a drop too: fast, but no cut)
        const side = I.S.uSide.value, y = (I.logoRig.matrix.elements[13] - FLOOR_Y) * side;
        if (k > 0) worst = Math.max(worst, Math.abs(height(h) - cam), Math.abs(y - logo));
        cam = height(h); logo = y;
        k++;
      }, 32);
      assert.ok(worst < (b === 'drop' ? 2.7 : 0.26), what + ': the most the camera or the logo moves in a frame: ' + worst.toFixed(3));
      KEYS.forEach(function (key) { assert.equal(I.shown[key], I.want[key], what + ': ' + key + ' ends on the chapter\'s own'); });
    });
  });
});

test('the picture is turned over only with the camera right at the surface and level, the logo half through it', function () {
  let turns = 0;
  (['breakdown', 'build'] as Chapter[]).forEach(function (low) {
    (['intro', 'groove', 'peak', 'outro', 'drop'] as Chapter[]).forEach(function (high) {
      [[high, low], [low, high]].forEach(function (pair) {
        const h = make(), p = new Player(h), I = inside(h);
        p.play(pair[0], 9.4, undefined, 32);
        let side = I.S.uSide.value, lastH = height(h);
        p.play(pair[1], 12, function () {
          const now = I.S.uSide.value;
          if (now !== side) {
            turns++;
            // (between two frames: the one before or the one after is at the surface, on a drop within a frame's rush)
            const near = Math.min(Math.abs(lastH), Math.abs(height(h)));
            assert.ok(near < (pair[1] === 'drop' ? 0.6 : 0.12), pair.join(' to ') + ': turned over ' + near.toFixed(3) + ' from the surface');
            const d = h.camera.getWorldDirection(new THREE.Vector3());
            assert.ok(Math.abs(d.y) < 0.05, pair.join(' to ') + ': the camera looks level there: ' + d.y.toFixed(3));
            assert.ok(Math.abs(I.S.uLens.value.x) < (pair[1] === 'drop' ? 1.6 : 0.6), pair.join(' to ') + ': the lip of chrome is on the lens');
          }
          side = now; lastH = height(h);
        }, 32);
        assert.equal(side, pair[1] === low ? -1 : 1, pair.join(' to ') + ': on the right side of the floor');
        assert.equal(Math.abs(I.S.uLens.value.x), 1.6, pair.join(' to ') + ': nothing left on the lens');
      });
    });
  });
  assert.equal(turns, 20, 'each way through the floor crosses it once');
});

test('through the floor: the lip of chrome sweeps over the horizon without a jump, and the logo is one whole on both sides of the frame that turns over', function () {
  (['groove', 'peak', 'intro', 'outro'] as Chapter[]).forEach(function (high) {
    [['breakdown', 0], ['build', 0], ['breakdown', 17]].forEach(function (to) {
      [false, true].forEach(function (up) {
        const h = make(), p = new Player(h), I = inside(h), low = to[0] as Chapter, what = up ? low + ' to ' + high : high + ' to ' + low;
        p.play(up ? low : high, 9.4, undefined, 32);
        const lip: number[] = [], through: number[] = [];
        let turn = -1, side = I.S.uSide.value;
        for (let k = 0; k < 220; k++) {
          h.update(p.frame(up ? high : low, (to[1] as number) + k * 138 / 3600, 0.3));
          lip.push(I.S.uLens.value.x); through.push(I.S.uThrough ? I.S.uThrough.value : 0);
          if (I.S.uSide.value !== side) { turn = k; side = I.S.uSide.value; }
        }
        assert.ok(turn > 2, what + ': it goes through');
        const step = function (k: number): number { return Math.abs(lip[k] - lip[k - 1]); };
        const beside = Math.max(step(turn - 2), step(turn - 1), step(turn + 1), step(turn + 2));
        assert.ok(step(turn) <= beside * 1.5 + 1e-3, what + ': the lip moves ' + step(turn).toFixed(3) + ' on the frame that turns over, ' + beside.toFixed(3) + ' beside it');
        assert.ok(Math.min(Math.abs(lip[turn]), Math.abs(lip[turn - 1])) < 0.13, what + ': it is on the horizon there: ' + lip[turn].toFixed(3));
        // (half of the logo is on our side of the surface; the other half is seen through it, in place of the first one's mirror image)
        assert.ok(through[turn] > 0.96 && through[turn - 1] > 0.96, what + ': the logo is whole on both frames: ' + through[turn - 1].toFixed(2) + ', ' + through[turn].toFixed(2));
        for (let k = 1; k < through.length; k++) assert.ok(Math.abs(through[k] - through[k - 1]) < 0.25, what + ': its other half fades in');
        assert.equal(through[through.length - 1], 0, what + ': and the surface is a mirror again');
      });
    });
  });
});

test('through the floor: the hall itself does not jump on the frame that turns over', function () {
  // a place on the screen shows a point over the floor before the turn, and after it that point's mirror image
  const row = function (h: Hero, y: number, z: number): number {
    h.camera.updateMatrixWorld();
    return new THREE.Vector3(0, FLOOR_Y + y * inside(h).S.uSide.value, z).project(h.camera).y;
  };
  const jumps: string[] = [];
  (['groove', 'peak', 'intro', 'outro'] as Chapter[]).forEach(function (high) {
    (['breakdown', 'build'] as Chapter[]).forEach(function (low) {
      [false, true].forEach(function (up) {
        for (let seed = 0; seed < 4; seed++) {
          const h = make(seed), p = new Player(h), I = inside(h);
          p.play(up ? low : high, 9.4, undefined, 32);
          const rows: number[][] = [];
          let turn = -1, side = I.S.uSide.value;
          for (let k = 0; k < 220; k++) {
            h.update(p.frame(up ? high : low, k * 138 / 3600, 0.3));
            rows.push([row(h, 0, 0), row(h, 2 * (up ? -1 : 1), 5), row(h, -1, -20)]);
            if (I.S.uSide.value !== side) { turn = k; side = I.S.uSide.value; }
          }
          [0, 1, 2].forEach(function (i) {
            const step = function (k: number): number { return rows[k][i] - rows[k - 1][i]; };
            const off = Math.abs(step(turn) - (step(turn - 1) + step(turn + 1)) / 2) * 540;
            if (off > 1.5) jumps.push((up ? low + ' to ' + high : high + ' to ' + low) + ', look ' + seed + ', point ' + i + ': ' + off.toFixed(1) + ' lines of 1080');
          });
        }
      });
    });
  });
  assert.deepEqual(jumps, []);
});

test('the mirror we go through is twice as sharp as the one at rest, the page\'s own size up to 2560 wide', function () {
  type Size = { width: number; height: number };
  const h = make(), I = h as unknown as { refl: Size; sharp: Size };
  [[1280, 720, 1280, 720], [1920, 1080, 1920, 1080], [2560, 1440, 2560, 1440], [3840, 2160, 2560, 1440]].forEach(function (s) {
    h.resize(s[0], s[1]);
    assert.deepEqual([I.sharp.width, I.sharp.height], [s[2], s[3]], s[0] + 'x' + s[1]);
    assert.deepEqual([I.refl.width * 2, I.refl.height * 2], [s[2], s[3]], s[0] + 'x' + s[1] + ', at rest');
  });
});

test('through the floor: the surface clears past the farthest corner of the letters', function () {
  const h0 = make(), rig = inside(h0).logoRig, mesh = rig.children[0] as THREE.Mesh, fs = (mesh.material as THREE.ShaderMaterial).fragmentShader;
  const m = /past != \(up < uThrough \* \(([\d.]+) \* uLogoS \+ abs\(uLogoH\)\)\)/.exec(fs);
  assert.ok(m, 'the line it clears by is in the shader');
  // the corners of the letters' box, and of every letter in it, are among these: the points that reach farthest up or down
  const at = mesh.geometry.getAttribute('position') as THREE.BufferAttribute, far: THREE.Vector3[] = [];
  for (let i = 0; i < at.count; i++) if (Math.abs(at.getY(i)) > 0.9) far.push(new THREE.Vector3().fromBufferAttribute(at, i));
  let most = 0, where = '';
  (['groove', 'peak', 'intro', 'outro'] as Chapter[]).forEach(function (high) {
    (['breakdown', 'build'] as Chapter[]).forEach(function (low) {
      [false, true].forEach(function (up) {
        // (the logo sways on its own slow clock: come to the crossing at many moments of it)
        for (let n = 0; n < 12; n++) {
          const h = make(n % 4), p = new Player(h), I = inside(h), S = (h as unknown as { S: { uLogoS: { value: number }; uLogoH: { value: number } } }).S;
          p.play(up ? low : high, 9.4 + n * 7, undefined, 128);
          for (let k = 0; k < 130; k++) {
            h.update(p.frame(up ? high : low, k * 138 / 3600, 0.3));
            if (I.S.uThrough.value < 0.98) continue;
            const v = new THREE.Vector3();
            for (const c of far) { const r = (Math.abs(v.copy(c).applyMatrix4(I.logoRig.matrix).y - FLOOR_Y) - Math.abs(S.uLogoH.value)) / S.uLogoS.value; if (r > most) { most = r; where = (up ? low + ' to ' + high : high + ' to ' + low); } }
          }
        }
      });
    });
  });
  assert.ok(most > 1, 'the crossings were looked at: ' + most.toFixed(3));
  assert.ok(Number(m![1]) > most, 'it clears ' + m![1] + ' of the logo\'s size, and the letters reach ' + most.toFixed(3) + ' (' + where + ')');
});

test('the logo is upright, reads from left to right and is whole on the screen in every chapter: small in the story, as wide as the screen on the drop', function () {
  const widths: { [c: string]: [number, number] } = { intro: [0.24, 0.38], groove: [0.24, 0.38], breakdown: [0.26, 0.42], drop: [0.8, 0.98], peak: [0.6, 0.82], outro: [0.3, 0.46] };
  CHAPTERS.forEach(function (c) {
    for (let seed = 0; seed < 4; seed++) {
      const h = make(seed), p = new Player(h);
      let k = 0;
      p.play(c, 40, function (f) {
        if (k++ % 30 || c === 'build' || (c === 'peak' && f.story.beatsIn > 23.9)) return;     // (in the build it spins; from the peak's 24th beat the ball takes it in)
        const l = onScreen(h, -5, 0), r = onScreen(h, 5, 0), t = onScreen(h, 0, 1), b = onScreen(h, 0, -1), w = (r.x - l.x) / 2;
        assert.ok(w >= widths[c][0] && w <= widths[c][1], c + ', shot ' + seed + ': ' + (w * 100).toFixed(0) + '% of the width');
        assert.ok(t.y > b.y, c + ': upright');
        assert.ok(l.x > -1 && r.x < 1 && t.y < 0.9 && b.y > -0.9, c + ', shot ' + seed + ': whole on the screen');
      }, 40);
    }
  });
});

test('in the build the lasers find the logo one by one, each on a beat, until all of them hold it; it spins faster; the drop lets go at once', function () {
  const h = make(), p = new Player(h), I = inside(h);
  p.play('breakdown', 16);
  let held = 0, most = 0;
  const turns: number[] = [];
  p.play('build', 64, function (f) {
    let n = 0;
    for (let i = 0; i < NB; i++) if (I.S.uBeamL.value[i].y > 0.5) n++;
    assert.ok(n >= held, 'none lets go before the drop');
    if (n > held) assert.ok(f.audio.onBeat, 'a laser strikes ' + f.audio.beatPhase.toFixed(2) + ' into a beat');
    most = Math.max(most, n - held); held = n;
    if (I.turnLen > 0 && I.turnLen !== turns[turns.length - 1]) turns.push(I.turnLen);
    if (f.audio.beatInBar === 0 && f.audio.beatPhase < 0.03) { // (whatever the pace, it looks at us on the bar line)
      const l = onScreen(h, -5, 0), r = onScreen(h, 5, 0);
      assert.ok(I.turnLen === 8 || (r.x - l.x) / 2 > 0.28, 'beat ' + f.story.beatsIn.toFixed(1) + ': it faces us on the bar line: ' + ((r.x - l.x) / 2).toFixed(2));
    }
  });
  assert.equal(held, NB, 'all of them at the end');
  assert.ok(most <= 2, 'one by one: at most ' + most + ' in a beat');
  assert.deepEqual(turns, [8, 4, 2, 1], 'faster and faster, never slower');
  p.play('drop', 0.01);
  for (let i = 0; i < NB; i++) assert.equal(I.S.uBeamL.value[i].y, 0, 'laser ' + i + ' lets go on the drop\'s first frame');
  p.play('drop', 2);
  assert.ok(inside(h).S.uRay.value.y > 0.3, 'the beams are the logo\'s now');
});

test('the last two beats of a build looped eight times, a build of two beats after an outro, a drop looped: finite, bounded, nothing piles up', function () {
  const h = make(), p = new Player(h), I = inside(h);
  const pose = function (what: string): void {
    finite(h, what);
    KEYS.forEach(function (key) { assert.ok(Math.abs(I.shown[key]) <= 25, what + ': ' + key + ' is ' + I.shown[key]); });
    I.S.uBeamA.value.forEach(function (b, i) { assert.ok(b.w >= 0 && b.w < 3, what + ': laser ' + i + ' at ' + b.w); });
    I.S.uRip.value.forEach(function (r) { assert.ok(r.w >= 0 && r.w <= 3, what + ': a ripple of ' + r.w); });
  };
  p.play('build', 62, undefined, 64);
  for (let n = 0; n < 8; n++) for (let k = 0; k < 52; k++) { const inn = 62 + k / 52 * 2; h.update(p.frame('build', inn, inn / 64)); pose('loop ' + n); }
  p.play('drop', 3); p.play('outro', 6); p.play('build', 2, function () { pose('a build of two beats'); });
  for (let n = 0; n < 6; n++) for (let k = 0; k < 104; k++) { const inn = k / 26; h.update(p.frame('drop', inn, inn / 16)); pose('the drop looped, ' + n); }
  assert.ok(height(h) > 1, 'up in the hall');
});

test('the breath: for the two beats before a drop that is known one laser is left, on a logo that faces us; a loop does not stay in it, and with no beat known there is none', function () {
  const lasers = function (h: Hero): number[] { return inside(h).S.uBeamA.value.map(function (b) { return b.w; }); };
  const light = function (h: Hero): number { return (h as unknown as { S: { uLv: V4 } }).S.uLv.value.x; };
  const h = make(), p = new Player(h), I = inside(h);
  p.play('build', 64, function (f) {
    const left_ = 64 - f.story.beatsIn;
    if (left_ > 2.1) assert.ok(I.breath < 1e-9, 'no breath ' + left_.toFixed(1) + ' beats before it');
    if (left_ > 1) return;
    const b = lasers(h);
    assert.ok(b[0] > 0.8, 'the one laser: ' + b[0]);
    for (let i = 1; i < NB; i++) assert.ok(b[i] < 0.06, 'laser ' + i + ' is out: ' + b[i]);
    assert.ok(light(h) < 0.1, 'the hall is dark: ' + light(h));
    const l = onScreen(h, -5, 0), r = onScreen(h, 5, 0);
    assert.ok((r.x - l.x) / 2 > 0.3, 'it faces us: ' + ((r.x - l.x) / 2).toFixed(2));
  }, 64, function (inn) { return { toDrop: 64 - inn }; });
  p.play('drop', 0.5);
  assert.ok(light(h) > 0.4, 'and the light is back within half a beat: ' + light(h));
  // the last half beat, beat and two beats before the drop, looped: it breathes, and it does not stay in the dark
  [0.5, 1, 2, 4].forEach(function (len) {
    const g = make(), q = new Player(g);
    q.play('build', 64 - len, undefined, 64, function (inn) { return { toDrop: 64 - inn }; });
    let sum = 0, n = 0;
    for (let k = 0; k < 416; k++) { const inn = 64 - len + (k / 26) % len; g.update(q.frame('build', inn, inn / 64, 1 / 60, { toDrop: 64 - inn })); finite(g, 'a loop of ' + len); sum += light(g); n++; }
    assert.ok(sum / n > 0.35, 'a loop of ' + len + ' beats does not stay in the dark: ' + (sum / n).toFixed(2));
    q.play('drop', 1); assert.ok(light(g) > 0.8, 'the drop out of a loop of ' + len + ' is lit');
  });
  const m = make(), q = new Player(m);
  q.play('build', 64, function () { assert.ok(inside(m).breath < 1e-9, 'none by the microphone'); });
});

test('eight loops of the last two beats, a step out, then the drop: the breath still comes before it', function () {
  [8, 40].forEach(function (loops) {
    const h = make(), p = new Player(h), I = inside(h);
    p.play('build', 62, undefined, 64, function (inn) { return { toDrop: 64 - inn }; });
    for (let k = 0; k < loops * 52; k++) { const inn = 62 + (k % 52) / 26; h.update(p.frame('build', inn, inn / 64, 1 / 60, { toDrop: 64 - inn })); }
    for (let k = 0; k < 104; k++) { const inn = 60 + k / 26; h.update(p.frame('build', inn, inn / 64, 1 / 60, { toDrop: 64 - inn })); }
    assert.ok(I.breath > 0.9, loops + ' loops: the breath before the drop is ' + I.breath.toFixed(2));
  });
});

test('the last beats before a drop, looped: the breath is held once, and from the first wrap on the light only comes back', function () {
  // (a loop is never cut on the very beat: it begins on it, or up to a fifth of a beat early or late; one may also end soon after the breath began)
  const again: string[] = [];
  [120, 128, 140].forEach(function (bpm) {
    [[0.5, 0], [1, 0], [1, 0.1], [1, 1.8], [2, 0], [2, 0.08], [2, 0.19], [2, -0.1], [3, 0], [3, 0.1]].forEach(function (loop) {
      const len = loop[0], early = loop[1], from = 64 - len - early;
      const h = make(), p = new Player(h, bpm), I = inside(h), what = bpm + ' BPM, a loop of ' + len + ' begun ' + early + ' beats early';
      p.play('build', from, undefined, 64, function (inn) { return { toDrop: 64 - inn }; });
      let held = I.breath, low = 1, dip = 0;
      const start = p.beat;
      while (p.beat - start < 24) {
        const gone = p.beat - start, inn = from + gone % len;
        h.update(p.frame('build', inn, inn / 64, 1 / 60, { toDrop: 64 - inn }));
        if (gone < len) { held = Math.max(held, I.breath); continue; }
        low = Math.min(low, I.breath); dip = Math.max(dip, I.breath - low);
      }
      assert.ok(held > (early > 1 ? 0.5 : 0.9), what + ': it is held the first time: ' + held.toFixed(2));
      assert.ok(low < 0.001, what + ': the light comes back: ' + low.toFixed(3));
      if (dip > 0.02) again.push(what + ': the light dips by ' + (95 * dip).toFixed(0) + '% again');
    });
  });
  assert.deepEqual(again, []);
});

/** Follows how far the light is held back: `dip`, the most it has gone out again since it last came back. */
class Dips {
  low = 1; dip = 0;
  see(breath: number): void { this.low = Math.min(this.low, breath); this.dip = Math.max(this.dip, breath - this.low); }
}
// Loops and rolls that end between the two-beat mark and a beat before the drop (their beats, of a build of 64), and some that end just before the mark
const ACROSS = [[61.2, 62.2], [60.05, 62.05], [60.1, 62.1], [60.2, 62.2], [58.1, 62.1], [54.1, 62.1], [46.1, 62.1], [61.9, 62.15], [61.95, 62.075], [61.6, 62.1], [61, 63], [59, 63], [55, 63], [59.1, 63.1], [61.5, 62.9], [59.9, 61.9], [60, 62]];

test('a loop or a roll across the two-beat mark: the hall dips no second time however long it is held, and let go, the dark moment comes before the drop', function () {
  const again: string[] = [], missing: string[] = [];
  const to = function (inn: number): Partial<Story> { return { toDrop: 64 - inn }; };
  [120, 128, 140].forEach(function (bpm) {
    ACROSS.forEach(function (loop) {
      [1, 2, 3, 12].forEach(function (passes) { // how often it is played before the DJ lets go
        const from = loop[0], len = loop[1] - from, h = make(), p = new Player(h, bpm), I = inside(h), step = bpm / 3600;
        const what = bpm + ' BPM, beats ' + from + ' to ' + loop[1] + ' played ' + passes + ' times';
        p.play('build', from, undefined, 64, to);
        const d = new Dips();
        for (let gone = 0; gone < passes * len; gone += step) {
          const inn = from + gone % len;
          h.update(p.frame('build', inn, inn / 64, 1 / 60, to(inn)));
          if (gone >= len) d.see(I.breath);
        }
        if (d.dip > 0.02) again.push(what + ': the light dips by ' + (95 * d.dip).toFixed(0) + '% again');
        // let go: on from the loop's end to the drop, dark 0.7 of a beat later (or as long after the mark)
        let least = 1;
        for (let inn = loop[1]; inn < 64; inn += step) { h.update(p.frame('build', inn, inn / 64, 1 / 60, to(inn))); if (inn > Math.max(62, loop[1]) + 0.7) least = Math.min(least, I.breath); }
        if (least < 0.9) missing.push(what + ': let go, the light is held back by ' + (95 * least).toFixed(0) + '% only');
      });
    });
  });
  assert.deepEqual({ again, missing }, { again: [], missing: [] });
});

test('the same on the decks, whose page runs a little past a loop\'s end, now more, now less: one dark moment as the loop is met, one before the drop', function () {
  const drop = MAP.chapters.filter(function (c) { return c.chapter === 'build'; })[0].toBeat;
  const again: string[] = [], missing: string[] = [];
  [[2, 2], [2, 1.9], [4, 2], [4, 1.9], [4, 1], [2, 1], [1, 2], [1, 1.8], [0.5, 1.9], [0.25, 1.85], [0.25, 2]].forEach(function (loop) { // its length, and how long before the drop it ends
    [0, 0.009, 0.016, 0.024].forEach(function (phase) {
      const len = loop[0], what = 'a loop of ' + len + ' that ends ' + loop[1] + ' beats before the drop, phase ' + phase;
      const r = new Rig({ 'A|nobody|167': 'chrome' }), c = new Cdj(1), h = make(), I = inside(h);
      r.send({ t: 'track', deck: 1, analysis: named('A') });
      c.ms = ms(drop - 12); c.playing = c.onAir = true; c.precisePhase = phase; r.cdjs = [c];
      const d = new Dips(); let least = 1, told = NaN, wraps = 0, held = true;
      r.each = function () {
        const s = r.director.cur.clock.story;
        h.update(Object.assign({ audio: r.a, t: r.t, beats: r.a.beatPos, travel: r.a.beatPos, dt: 0.017, colors: COLORS, variant: 0, story: s }, AT_REST) as Frame);
        if (s.chapter !== 'build' || s.toDrop === null) return;
        if (s.beatsIn < told) wraps++;
        told = s.beatsIn;
        // (the page may meet the mark for the first time on the second pass: it ran past the loop's end by nothing on the first)
        if (held && wraps > 1) d.see(I.breath);
        if (!held && s.toDrop < loop[1] - 0.8) least = Math.min(least, I.breath);
      };
      c.loop = [ms(drop - loop[1] - len), ms(drop - loop[1])];
      r.run((12 - loop[1] + 16) * BEAT / 1000);
      assert.ok(wraps > 3, what + ': it was looped: ' + wraps);
      held = false; c.loop = null;
      r.run((loop[1] + len) * BEAT / 1000);
      if (d.dip > 0.15) again.push(what + ': the light dips by ' + (95 * d.dip).toFixed(0) + '% again');
      if (least < 0.9) missing.push(what + ': let go, the light is held back by ' + (95 * least).toFixed(0) + '% only');
    });
  });
  assert.equal(BASE.bpm, 138);
  assert.deepEqual({ again, missing }, { again: [], missing: [] });
});

test('a loop before one drop takes nothing from the next one\'s dark moment, and when the music stands still in it the light comes back, and goes again as it plays on', function () {
  const to = function (inn: number): Partial<Story> { return { toDrop: 64 - inn }; };
  /** A build from beat 60 to its drop: the dark is there half a beat after the two-beat mark. */
  const whole = function (h: Hero, p: Player, what: string): void {
    for (let inn = 60; inn < 64; inn += p.bpm / 3600) { h.update(p.frame('build', inn, inn / 64, 1 / 60, to(inn))); if (inn > 62.5) assert.ok(inside(h).breath > 0.9, what + ': at beat ' + inn.toFixed(2) + ' ' + inside(h).breath.toFixed(2)); }
  };
  const looped = function (): { h: Hero; p: Player } {
    const h = make(), p = new Player(h);
    p.play('build', 60, undefined, 64, to);
    for (let k = 0; k < 208; k++) { const inn = 60 + (k / 26) % 2.9; h.update(p.frame('build', inn, inn / 64, 1 / 60, to(inn))); }
    return { h, p };
  };
  // the DJ leaves the looped build for a drop, by a cue into its middle, and the next build comes
  const a = looped();
  for (let k = 0; k < 104; k++) a.h.update(a.p.frame('drop', 4 + k / 26, 0.3));
  a.p.play('breakdown', 8);
  whole(a.h, a.p, 'the next drop');
  // the scene is entered anew
  const b = looped(); b.h.enter(); whole(b.h, new Player(b.h), 'entered anew');
  // the music stands still a beat and a half before the drop, then plays on
  const c = make(), p = new Player(c), I = inside(c);
  p.play('build', 62.5, undefined, 64, to);
  for (let k = 0; k < 156; k++) c.update(p.frame('build', 62.5, 62.5 / 64, 1 / 60, to(62.5)));
  assert.ok(I.breath < 0.01, 'the light is back after six beats: ' + I.breath.toFixed(2));
  for (let inn = 62.5; inn < 64; inn += p.bpm / 3600) c.update(p.frame('build', inn, inn / 64, 1 / 60, to(inn)));
  assert.ok(I.breath > 0.9, 'and the dark moment comes: ' + I.breath.toFixed(2));
});

test('the beads keep their way in the build: none is thrown round as they are drawn in, or as a build is called off', function () {
  // the shader's own angle of a bead: its place and its pace times how far they have all gone round
  const pace = function (x: number): number { return 0.4 + 3.2 / (2.2 + 9.0 * Math.sqrt(x)); };
  const h = make(), p = new Player(h), S = (h as unknown as { S: { uBeads: V4 } }).S;
  let was = 0, most = 0;
  const look = function (): void { const z = S.uBeads.value.z; assert.ok(z >= was, 'never backwards'); most = Math.max(most, (z - was) * pace(0)); was = z; };
  p.play('breakdown', 16, look); p.play('build', 40, look, 64); p.play('breakdown', 16, look); p.play('build', 16, look);
  assert.ok(most < 0.09, 'the most a bead goes round in a frame: ' + most.toFixed(3) + ' rad');
  const bead = h.scene.children.map(function (o) { return (o as THREE.Mesh).material as THREE.ShaderMaterial; }).filter(function (m) { return m && /uBeads;/.test(m.vertexShader || ''); })[0];
  assert.ok(/uBeads\.z \* \(0\.4 \+ 3\.2 \/ \(2\.2 \+ 9\.0 \* sqrt\(aRand\.x\)\)\)/.test(bead.vertexShader), 'the pace in the shader is the bead\'s own, not its distance\'s');
});

test('a loop or a cue inside a chapter glides too: no value jumps', function () {
  const h = make(), p = new Player(h), I = inside(h);
  p.play('breakdown', 30.2, undefined, 64);
  const was = Object.assign({}, I.shown);
  h.update(p.frame('breakdown', 3, 0.05));
  KEYS.forEach(function (key) { assert.ok(Math.abs(I.shown[key] - was[key]) < 1e-9, key + ' jumps from ' + was[key] + ' to ' + I.shown[key]); });
});

test('a cue into the middle of any chapter stands in its picture within three beats and a bit, from under the floor as well', function () {
  CHAPTERS.forEach(function (a) {
    CHAPTERS.forEach(function (b) {
      if (a === b) return;
      const h = make(), p = new Player(h), I = inside(h);
      p.play(a, 9.4, undefined, 32);
      let worst = 0;
      for (let k = 0; k < 90; k++) { const y = height(h), side = I.S.uSide.value; h.update(p.frame(b, 17 + k * 138 / 3600, 0.5)); if (I.S.uSide.value === side) worst = Math.max(worst, Math.abs(height(h) - y)); }
      KEYS.forEach(function (key) { assert.equal(I.shown[key], I.want[key], a + ' to the middle of ' + b + ': ' + key); });
      assert.ok(b === 'drop' || worst < 0.5, a + ' to the middle of ' + b + ': the camera moves ' + worst.toFixed(2) + ' in a frame');
    });
  });
});

test('every chapter holds for four minutes: finite, and something moves on every kick', function () {
  CHAPTERS.forEach(function (c) {
    const h = make(), p = new Player(h, 138), I = inside(h);
    let kicks = 0, rings = 0, k = 0;
    p.play(c, 552, function (f) {
      if (k++ % 60 === 0) finite(h, c);
      if (!f.audio.onKick || f.story.beatsIn < 12) return;
      kicks++;
      if (I.S.uRip.value.some(function (r) { return r.z === 0 && r.w > 0.2; })) rings++;
    }, 552);
    if (quiet(c)) assert.equal(kicks, 0, c + ' has no kick in this track');
    else assert.ok(rings === kicks && kicks > 500, c + ': ' + rings + ' rings on the mirror for ' + kicks + ' kicks');
  });
});

/** What the eye sees of the scene's own light, one number each: nothing of it may switch in a frame. */
function levels(h: Hero): { [name: string]: number } {
  const S = (h as unknown as { S: { [name: string]: { value: never } } }).S;
  const out: { [name: string]: number } = { bloom: h.bloom, split: h.split };
  const put = function (name: string, v: unknown): void { const n: number[] = []; numbers(v, n); n.forEach(function (x, i) { out[name + '.' + i] = x; }); };
  ['uLv', 'uAir', 'uSweepAmt', 'uRay', 'uShower', 'uTile', 'uHeat', 'uMoons', 'uDoors', 'uChop', 'uR0', 'uR1', 'uR2', 'uLogoS'].forEach(function (k) { put(k, S[k].value); });
  out['uRay.0'] /= 5;                                    // (a number of beams, five at the most)
  put('ball', (S.uBall.value as unknown as THREE.Vector2).y);
  put('beads', (S.uBeads.value as unknown as THREE.Vector4).x); put('vortex', (S.uBeads.value as unknown as THREE.Vector4).w);
  put('flash', (S.uLens.value as unknown as THREE.Vector3).z);
  // the sparks and the crown die by their age: it only ever runs on
  put('sparks', 1 / (1 + (S.uSparkAge.value as unknown as number))); put('crown', 1 / (1 + (S.uCrown.value as unknown as THREE.Vector2).x));
  (S.uBeamA.value as unknown as THREE.Vector4[]).forEach(function (b, i) { out['laser ' + i] = b.w; });
  (S.uBeamL.value as unknown as THREE.Vector3[]).forEach(function (b, i) { out['laser ' + i + ' strikes'] = b.y * (S.uBeamA.value as unknown as THREE.Vector4[])[i].w; });
  (S.uSpotB.value as unknown as THREE.Vector4[]).forEach(function (b, i) { out['shaft ' + i] = b.w; });
  return out;
}

test('no light switches in one frame, whatever chapter a cue leaves and enters between two beats (only the drop hits at once)', function () {
  CHAPTERS.forEach(function (a) {
    [0.35, 1.4, 9.4].forEach(function (into) {
      CHAPTERS.forEach(function (b) {
        if (b === 'drop' || a === b) return;
        const h = make(), p = new Player(h), what = a + ' (' + into + ' beats in) to ' + b;
        if (a === 'drop') p.play('build', 16);     // (so the drop has all it can have)
        p.play(a, into, undefined, 32);
        let was = levels(h), k = 0;
        p.play(b, 0.5, function () {
          const now = levels(h);
          Object.keys(now).forEach(function (n) {
            const d = Math.abs(now[n] - was[n]);
            // (the flash dies fast by itself, and a laser that is called away is gone in a third of a beat)
            assert.ok(d < (n === 'flash.0' ? 0.35 : n.startsWith('laser') && now[n] < was[n] ? 0.2 : 0.14), what + ', frame ' + k + ': ' + n + ' goes from ' + was[n].toFixed(3) + ' to ' + now[n].toFixed(3) + ' in one frame');
          });
          was = now; k++;
        }, 32);
      });
    });
  });
});

test('an own exit and an own entrance begin and end without a switch, also when the chapter changes under them', function () {
  const moves: Array<{ side: 'exit' | 'arrive'; beats: number }> = [{ side: 'exit', beats: 8 }, { side: 'exit', beats: 4 }, { side: 'arrive', beats: 8 }, { side: 'arrive', beats: 4 }];
  CHAPTERS.forEach(function (a) {
    CHAPTERS.forEach(function (b) {
      if (b === 'drop') return;
      moves.forEach(function (m) {
        const h = make(), p = new Player(h), I = inside(h), what = m.side + ' over ' + m.beats + ' beats in ' + a + ', then ' + b;
        const start = p.beat;
        let was: { [name: string]: number } | null = null, y = NaN;
        const step = function (c: Chapter, inn: number): void {
          const f = p.frame(c, inn, Math.min(1, inn / 32));
          const x = Math.min(1, Math.max(0, (f.audio.beatPos - start - (m.side === 'exit' ? 4 : 0)) / m.beats));
          if (m.side === 'exit') { if (x > 0) Object.assign(f, { exit: x, own: true, moment: 'phrase', moveBeats: m.beats }); }
          else if (x < 1) Object.assign(f, { arrive: x, own: true, moment: 'phrase', moveBeats: m.beats });
          h.update(f);
          const now = levels(h), at = I.logoRig.matrix.elements[13] - FLOOR_Y;   // (from the surface to our side of it)
          if (was) {
            const w = was, beat = f.audio.beatPhase * 60 / 138 < 1 / 30;       // (on a beat everything may jump up)
            if (!beat && f.story.beatsIn > 0.6) Object.keys(now).forEach(function (n) { if (n !== 'flash.0') assert.ok(now[n] - w[n] < (f.story.chapter === 'build' && n.startsWith('laser') ? 0.4 : 0.14) && w[n] - now[n] < 0.26 * Math.max(1, w[n]), /* (in the build a laser locks on in three frames, on a beat; a kick dies fast) */ what + ', ' + x.toFixed(2) + ' of the way: ' + n + ' goes from ' + w[n].toFixed(3) + ' to ' + now[n].toFixed(3)); });
            // (on a drop the logo comes up within a beat, everywhere else it glides)
            if (a !== 'drop') assert.ok(Math.abs(at - y) < 0.35, what + ', ' + x.toFixed(2) + ' of the way: the logo moves by ' + Math.abs(at - y).toFixed(3) + ' in a frame');
          }
          was = now; y = at;
        };
        for (let k = 0; k < 160; k++) step(a, k * 138 / 3600);
        for (let k = 0; k < 260; k++) step(b, k * 138 / 3600);
      });
    });
  });
});

test('the shutters slam open on the music\'s bar line, also when the drop starts the count of bars anew, and none comes near shut', function () {
  [0, 1, 2.5, 7].forEach(function (odd) {
    const h = make(), p = new Player(h), I = inside(h);
    p.play('build', 16 + odd);
    p.origin = p.beat;                       // the engine sets the bar to the drop's downbeat
    p.play('drop', 16);
    let was = Array.from(I.S.uDoor.value), opened = 0;
    p.play('peak', 64, function (f) {
      const now = Array.from(I.S.uDoor.value);
      for (let i = 0; i < NG; i++) {
        const z = -74 + (((i * 12 + I.S.uGateTravel.value) % 96) + 96) % 96;
        if (now[i] > 0 && was[i] === 0 && z < -7.5) { opened++; assert.equal(f.audio.beatInBar, 0, odd + ' beats off: a gate opens on beat ' + f.audio.beatInBar); assert.ok(f.audio.beatPhase < 0.1, 'and on its line'); }
        if (z > -3) assert.ok(now[i] > 0.5, 'a gate at ' + z.toFixed(1) + ' stands ' + now[i].toFixed(2) + ' open');
      }
      was = now;
    });
    assert.ok(opened >= 12, odd + ' beats off: ' + opened + ' gates opened on 16 bars');
  });
});

test('after a second drop two gates go by in a bar, and they open on its first and its third beat', function () {
  const h = make(), p = new Player(h), I = inside(h);
  p.play('build', 16); p.play('drop', 16); p.play('peak', 16); p.play('breakdown', 16); p.play('build', 16); p.play('drop', 16); p.play('peak', 8);
  let was = Array.from(I.S.uDoor.value), on = 0, off = 0;
  p.play('peak', 64, function (f) {
    const now = Array.from(I.S.uDoor.value);
    for (let i = 0; i < NG; i++) if (now[i] > 0 && was[i] === 0) { if (f.audio.beatInBar % 2 === 0 && f.audio.beatPhase < 0.1) on++; else off++; }
    was = now;
  }, 72);
  assert.ok(on >= 26 && off <= 2, on + ' gates open on the beat, ' + off + ' beside it, in 16 bars');
});

test('one flash a drop, on its first beat, and none anywhere else', function () {
  const h = make(), p = new Player(h), I = inside(h);
  const flash = function (): number { return I.S.uLens.value.z; };
  p.play('build', 16, function () { assert.ok(flash() < 1e-9); });
  let last = Infinity;
  p.play('drop', 16, function (f) {
    assert.ok(flash() <= last, 'it only dies away');
    if (f.story.beatsIn > 2) assert.ok(flash() < 0.01, 'gone in two beats');
    last = flash();
  });
  p.play('peak', 32, function () { assert.ok(flash() < 1e-9); });
});

test('a loop round the drop does not flash again on every pass: one flash in four beats at the most', function () {
  const h = make(), p = new Player(h), I = inside(h);
  p.play('build', 16);
  let hits = 0, last = 0;
  const from = p.beat;
  // half a beat of build, half a beat of drop, over and over; then half a beat inside the drop
  for (let n = 0; n < 16; n++) for (let k = 0; k < 26; k++) {
    h.update(k < 13 ? p.frame('build', 15.5 + k / 26, 0.98) : p.frame('drop', (k - 13) / 26, 0.01));
    if (I.S.uLens.value.z > last + 0.5) hits++;
    last = I.S.uLens.value.z;
  }
  for (let n = 0; n < 32; n++) for (let k = 0; k < 13; k++) { h.update(p.frame('drop', k / 26, 0.01)); if (I.S.uLens.value.z > last + 0.5) hits++; last = I.S.uLens.value.z; }
  assert.ok(hits <= Math.ceil((p.beat - from) / 4), hits + ' flashes in ' + (p.beat - from).toFixed(0) + ' beats');
  assert.ok(hits >= 1);
});

test('a palette that changes in the breakdown glides: no hue switches in one frame', function () {
  for (let a = 0; a < PALETTES.length; a++) for (let b = 0; b < PALETTES.length; b++) {
    if (a === b) continue;
    const h = make(), p = new Player(h);
    const from = [PALETTES[a].a, PALETTES[a].b, PALETTES[a].c].map(function (c) { return new THREE.Color(c); }), to = [PALETTES[b].a, PALETTES[b].b, PALETTES[b].c].map(function (c) { return new THREE.Color(c); });
    let was: { [name: string]: number } | null = null;
    for (let k = 0; k < 200; k++) {
      const f = p.frame('breakdown', 20 + k * 138 / 3600, 0.5), x = Math.min(1, Math.max(0, (k - 20) / 120));   // (the page takes two seconds)
      f.colors = { a: from[0].clone().lerp(to[0], x), b: from[1].clone().lerp(to[1], x), c: from[2].clone().lerp(to[2], x) };
      h.update(f);
      const now = levels(h);
      if (was) for (const n of Object.keys(now)) if (n.startsWith('uR')) assert.ok(Math.abs(now[n] - was[n]) < 0.12, PALETTES[a].name + ' to ' + PALETTES[b].name + ': ' + n + ' goes from ' + was[n].toFixed(2) + ' to ' + now[n].toFixed(2));
      was = now;
    }
  }
});

test('a glide starts where it was and lands: the share of the picture before falls from 1 to 0 and never turns back', function () {
  [true, false].forEach(function (drop) {
    assert.equal(left(0, drop), 1); assert.equal(left(1, drop), 0); assert.equal(left(7, drop), 0);
    for (let i = 1; i <= 100; i++) assert.ok(left(i / 100, drop) <= left((i - 1) / 100, drop));
  });
});

[true, false].forEach(function (again) { test('the same frames to a fresh Chrome and to one that has already told a whole story, ' + (again ? 'entered again' : 'not even entered again') + ': the same picture', function () {
  const old = make(), fresh = make();
  const p = new Player(old);
  CHAPTERS.forEach(function (c) { p.play(c, 20); });
  if (again) old.enter();
  inside(old).seed = inside(fresh).seed;
  const a = new Player(old), b = new Player(fresh);
  (['intro', 'groove', 'breakdown'] as Chapter[]).forEach(function (c) { a.play(c, 12); b.play(c, 12); });
  const x = all(old), y = all(fresh);
  x.forEach(function (n, i) { assert.ok(Math.abs(n - y[i]) < 1e-6, 'value ' + i + ': ' + n + ' against ' + y[i]); });
}); });

// ---- The logo lives in the hall: under the mirror, behind a great bead, in the ball, and back again ----------------
/** What stands before the logo, or where it has gone: each 0 (it is clear of it) to 1 (none of it can be seen for it). */
function hiddenBy(h: Hero): { floor: number; ball: number; bead: number } {
  const I = inside(h), S = (h as unknown as { S: { [n: string]: { value: never } } }).S, up = I.S.uSide.value;
  const corners = [[-5, -1], [-5, 1], [5, -1], [5, 1], [0, 1], [0, -1]].map(function (c) { return new THREE.Vector3(c[0], c[1], 0).applyMatrix4(I.logoRig.matrix); });
  const b = S.uBallC.value as unknown as THREE.Vector4, ball = (S.uBall.value as unknown as THREE.Vector2).y;
  const under = corners.filter(function (c) { return c.y < FLOOR_Y; }).length / corners.length;
  const inBall = ball < 0.95 ? 0 : corners.filter(function (c) { return c.distanceTo(new THREE.Vector3(b.x, b.y, b.z)) < b.w * 0.985; }).length / corners.length;
  // the great bead, as its shader places it: on the line from us to the logo, 1.8 times a giant
  const ph = S.uGreat.value as unknown as number, y = S.uLogoH.value as unknown as number, from = Math.max(8.5, y + 6), at = (from + 2.6) * (1 - ph) - 1.6;
  const beads = S.uBeads.value as unknown as THREE.Vector4, d = h.camera.position, near = 4.6 / Math.hypot(d.x, d.z);
  const seenAt = d.y - FLOOR_Y + (at - (d.y - FLOOR_Y)) / (1 - near), wide = 1.8 * 1.15 / (1 - near);   // where it stands on the logo's plane, and how large
  const bead = ph >= 1 || up > 0 || beads.x < 0.3 ? 0 : Math.max(0, 1 - Math.abs(seenAt - y) / wide);
  return { floor: under, ball: inBall, bead: Math.min(1, bead * 2) * (S.uGreatS.value as unknown as number) };   // (as much of it as it has of its size)
}
/** The row of 1080 the middle of the logo stands on, as the picture shows it (turned over, under the floor). */
const row = function (h: Hero): number { return 540 - 540 * onScreen(h, 0, 0, 0).y; };
/** From beat `from` of the made-up track on, and after `lead` beats a hot cue onto beat `cue`: a deck, through the page's own deck code. */
function onDeck(from: number, lead: number, cue: number | null, beats: number, each: (h: Hero, s: Story, cued: boolean) => void): void {
  const r = new Rig({ 'A|nobody|167': 'chrome' }), c = new Cdj(1), h = make();
  r.send({ t: 'track', deck: 1, analysis: named('A') });
  c.ms = ms(from); c.playing = c.onAir = true; r.cdjs = [c];
  let cued = false;
  r.each = function () {
    const s = r.director.cur.clock.story;
    h.update(Object.assign({ audio: r.a, t: r.t, beats: r.a.beatPos, travel: r.a.beatPos, dt: 0.017, colors: COLORS, variant: Math.floor(r.a.beatIndex / 16), story: s }, AT_REST) as Frame);
    if (s.source === 'decks') each(h, s, cued);
  };
  r.run(lead * BEAT / 1000);
  if (cue !== null) { c.ms = ms(cue); cued = true; }
  r.run(beats * BEAT / 1000);
}
const begins = function (c: Chapter): number { return MAP.chapters.filter(function (x) { return x.chapter === c; })[0].fromBeat; };
/** What takes the logo away, as numbers that may only glide. */
function glides(h: Hero): { [n: string]: number } {
  const S = (h as unknown as { S: { [n: string]: { value: never } } }).S, P = inside(h).shown, b = S.uBallC.value as unknown as THREE.Vector4;
  return { dip: P.dip, inball: P.inball, 'the ball\'s place': b.z / 8, 'the ball\'s size': b.w / 6, 'the logo\'s size': S.uLogoS.value, 'the tiles\' shade': S.uInBall.value };
}

test('the logo is away from time to time, by the chapter\'s own beats, and is back when the table says', function () {
  const table: Array<[Chapter, number, number, 'floor' | 'ball' | 'bead' | 'none']> = [
    ['intro', 5, 31, 'none'],
    ['groove', 6, 42.5, 'none'], ['groove', 48.5, 58.5, 'floor'],                      // the hall plays alone for a phrase
    ['breakdown', 8.2, 13, 'none'], ['breakdown', 21, 25.5, 'bead'], ['build', 1, 31, 'none'],   // the great bead passes, and is past before the build
    ['drop', 1.5, 15.9, 'none'],
    ['peak', 2, 23.5, 'none'], ['peak', 32.5, 39.5, 'ball'], ['outro', 8.5, 31, 'none'],         // the ball has it for two bars
  ];
  const seen = table.map(function () { return 0; }), faults: string[] = [];
  let last: { [n: string]: number } | null = null, great = 2, back = false;
  onDeck(0, 383, null, 0, function (h, s) {
    const now = hiddenBy(h), b = s.beatsIn;
    table.forEach(function (row, i) {
      if (s.chapter !== row[0] || b < row[1] || b > row[2]) return;
      seen[i]++;
      const ok = row[3] === 'none' ? now.floor + now.ball + now.bead === 0 : now[row[3]] > (row[3] === 'bead' ? 0.6 : 0.99);
      // (in the outro it rests half sunk, by its story)
      if (!ok && !(s.chapter === 'outro' && now.ball + now.bead === 0) && faults.length < 8) faults.push(row[0] + ' ' + b.toFixed(1) + ': wanted ' + row[3] + ', is ' + JSON.stringify(now));
    });
    if (s.chapter === 'groove' && b > 63.8) back = back || now.floor === 0;
    const g = glides(h), way = (h as unknown as { great: number }).great;
    if (last && !(s.chapter === 'drop' && b < 1.5)) for (const k of Object.keys(g)) if (Math.abs(g[k] - last[k]) > 0.05 && faults.length < 8) faults.push(s.chapter + ' ' + b.toFixed(2) + ': ' + k + ' goes from ' + last[k].toFixed(2) + ' to ' + g[k].toFixed(2) + ' in a frame');
    if (great < 1 && !(way >= great && way - great < 0.01)) faults.push(s.chapter + ' ' + b.toFixed(2) + ': the great bead jumped from ' + great.toFixed(3) + ' to ' + way.toFixed(3));
    last = g; great = way;
  });
  assert.deepEqual(faults, []);
  seen.forEach(function (n, i) { assert.ok(n > 20, table[i].join(' ') + ' was played: ' + n + ' frames'); });
  assert.ok(back, 'up again on the phrase line');
  // a breakdown with no room for it has none, and one of the microphone's, whose end nobody knows, has it
  for (const [len, known, some] of [[24, true, false], [30, true, false], [40, true, true], [24, false, true]] as Array<[number, boolean, boolean]>) {
    const h = make(), p = new Player(h); let least = 9;
    p.play('groove', 8);
    p.play('breakdown', len, function () { least = Math.min(least, (h as unknown as { great: number }).great); }, len, function (inn) { return known ? { beatsLeft: len - inn } : {}; });
    assert.equal(least < 1, some, 'a breakdown of ' + len + ' beats, its length ' + (known ? 'known' : 'not known'));
  }
});

test('one hot cue onto any chapter\'s first beat while the logo is away: it comes back over beats, and nothing that hid it jumps', function () {
  const faults: string[] = [];
  let looked = 0;
  // (28 beats before the cue: a scene brought in in the middle of a groove has 16 beats of its own intro first, and the great bead sets out on the 8th)
  for (const [from, what, least] of [[begins('groove') + 53.4, 'dip', 0.99], [begins('groove') + 45.6, 'dip', 0.4], [begins('breakdown') + 23.4, 'bead', 0.6], [begins('peak') + 37.4, 'inball', 0.99], [begins('peak') + 29.6, 'inball', 0.6]] as Array<[number, 'dip' | 'bead' | 'inball', number]>) for (const to of CHAPTERS) {
    let last: { [n: string]: number } | null = null, great = 2, size = 0, height0 = NaN, there = 0;
    onDeck(from - 28, 28, begins(to), 9, function (h, s, cued) {
      const g = glides(h), way = (h as unknown as { great: number }).great, wide = (h as unknown as { greatS: number }).greatS * Math.min(1, inside(h).shown.beads / 0.3), y = row(h);
      if (!cued) there = what === 'bead' ? hiddenBy(h).bead : inside(h).shown[what];
      if (cued && last && !(s.chapter === 'drop' && s.beatsIn < 1.5)) {
        looked++;
        for (const k of Object.keys(g)) if (Math.abs(g[k] - last[k]) > 0.08 && faults.length < 8) faults.push(from + ' to the ' + to + ', at beat ' + s.beatsIn.toFixed(2) + ' of the ' + s.chapter + ': ' + k + ' ' + last[k].toFixed(2) + ' to ' + g[k].toFixed(2));
        // (the fastest it goes by itself is 22 rows: out of the dip into the peak, whose logo is twice as large, and there it is still under the mirror)
        if (Math.abs(y - height0) > 30 && faults.length < 8) faults.push(from + ' to the ' + to + ', at beat ' + s.beatsIn.toFixed(2) + ' of the ' + s.chapter + ': the logo leapt from row ' + height0.toFixed(0) + ' to ' + y.toFixed(0));
        // (cued out of its round it dwindles where it is, and is taken away when nothing is left of it)
        if (great < 1 && size > 0.05 && !(way >= great && way - great < 0.02)) faults.push(from + ' to the ' + to + ': the great bead jumped');
        if (great < 1 && way < 1 && Math.abs(wide - size) > 0.12) faults.push(from + ' to the ' + to + ', at beat ' + s.beatsIn.toFixed(2) + ' of the ' + s.chapter + ': the great bead has ' + size.toFixed(2) + ' of its size, then ' + wide.toFixed(2));
      }
      last = g; great = way; size = wide; height0 = y;
    });
    assert.ok(there > least, 'what takes the logo away is there before the cue from beat ' + from + ': ' + what + ' ' + there.toFixed(2));
  }
  assert.ok(looked > 5000);
  assert.deepEqual(faults, []);
});

test('the picture turns over as the camera goes through the mirror, and the logo is where it was: from any moment that has it away, and into any', function () {
  const faults: string[] = [], per = 128 / 3600, h = make();
  let crossed = 0;
  /** Chapter `a` until its beat `leaves`, then `b` from its beat `on`: a chapter that simply ends (on 0), or a cue into the middle of one. */
  const go = function (a: Chapter, leaves: number, b: Chapter, on: number): void {
    const p = new Player(h, 128), name = a + ' left on ' + leaves + ', to beat ' + on + ' of the ' + b, sideOf = function (): number { return inside(h).S.uSide.value; };
    p.play(a === 'intro' ? 'groove' : 'intro', 5);
    for (let x = Math.max(0, leaves - 12); x < leaves; x += per) h.update(p.frame(a, x, x / 96));
    let last = row(h), side = sideOf(), times = 0;
    for (let x = on; x < on + 9; x += per) {
      h.update(p.frame(b, x, x / 96));
      const y = row(h), over = sideOf() !== side;
      if (over) times++;
      // (on a drop it comes up through the floor within a beat; elsewhere nothing moves it faster than this)
      if (Math.abs(y - last) > (over ? 8 : 16) && !(b === 'drop' && x < 1.5)) faults.push(name + (over ? ', as the picture turns over' : ', at beat ' + x.toFixed(1)) + ': from row ' + last.toFixed(0) + ' to ' + y.toFixed(0));
      last = y; side = sideOf();
    }
    assert.equal(times, 1, name + ': through the mirror once');
    crossed += times;
  };
  for (const under of ['breakdown', 'build'] as Chapter[]) {
    for (const over of ['intro', 'groove', 'drop', 'peak', 'outro'] as Chapter[]) { go(over, 12, under, 0); go(under, 20, over, 0); }
    for (let x = 43; x <= 64; x += 1.5) { go('groove', x, under, 0); go(under, 20, 'groove', x); }      // (down through the mirror, under it, and coming up)
    for (let x = 24; x <= 48; x += 1.5) { go('peak', x, under, 0); go(under, 20, 'peak', x); }          // (into the ball, in it, and out again)
  }
  assert.ok(crossed > 100, 'it went through ' + crossed + ' times');
  assert.deepEqual(faults.slice(0, 8), [], faults.length + ' faults');
});

test('after one hot cue back to a long chapter\'s own first beat, each moment comes again where the track\'s count says', function () {
  const faults: string[] = [];
  // [chapter, its length, the beat the cue leaves, what it is, the beats it hides the logo, the beats it is clear before that]
  const rows: Array<[Chapter, number, number, 'floor' | 'ball' | 'bead', number, number]> = [
    ['groove', 224, 53, 'floor', 53, 41], ['groove', 224, 100, 'floor', 53, 41], ['peak', 144, 37, 'ball', 36, 22], ['peak', 144, 84, 'ball', 36, 22],
    ['breakdown', 160, 10, 'bead', 25, 17], ['breakdown', 160, 26, 'bead', 25, 17], ['breakdown', 160, 36, 'bead', 25, 17], ['breakdown', 160, 74, 'bead', 25, 17], ['breakdown', 160, 110, 'bead', 25, 17],
  ];
  for (const [chapter, len, leaves, what, hides, clear] of rows) {
    const h = make(), p = new Player(h), per = 138 / 3600, name = 'the ' + chapter + ', left on beat ' + leaves;
    p.play(chapter === 'peak' ? 'drop' : 'intro', 16);
    let last = glides(h), after = 0;
    const step = function (inn: number): void {
      h.update(p.frame(chapter, inn, inn / len, 1 / 60, { beatsLeft: len - inn }));
      const g = glides(h);
      if (after++ > 0) for (const k of Object.keys(g)) if (Math.abs(g[k] - last[k]) > 0.08) faults.push(name + ', beat ' + inn.toFixed(1) + ': ' + k + ' leapt');
      last = g;
    };
    for (let b = 0; b < leaves; b += per) step(b);
    let seen = 0, was = hiddenBy(h).bead;
    for (let b = 0; b < 60; b += per) {   // (all of this is after the cue)
      step(b);
      const now = hiddenBy(h);
      if (Math.abs(now.bead - was) > 0.12) faults.push(name + ', beat ' + b.toFixed(1) + ' after the cue: the great bead comes or goes in a frame');
      was = now.bead;
      if (Math.abs(b - hides) < 0.5) { seen++; if (!(now[what] > 0.6)) faults.push(name + ': on beat ' + b.toFixed(1) + ' after it the word should be hidden: ' + JSON.stringify(now)); }
      if (Math.abs(b - clear) < 0.5 && now.floor + now.ball + now.bead > 0) faults.push(name + ': on beat ' + b.toFixed(1) + ' after it the word should be clear: ' + JSON.stringify(now));
    }
    assert.ok(seen > 10);
  }
  assert.deepEqual(faults.slice(0, 8), []);
});

test('whether the great bead comes is decided on its first beat and kept: no length told late, lost or passed begins it half way or takes it away', function () {
  const faults: string[] = [], per = 138 / 3600;
  const go = function (name: string, beats: number, left: (b: number) => number | null, comes: boolean | null, jump: [number, number] | null = null): void {
    const h = make(), p = new Player(h); let most = 0, was = 0, from = 9, back = false;
    p.play('groove', 8);
    for (let b = 0, k = 0; b < beats; b += per, k++) {
      if (jump && !back && b >= jump[0]) { b = jump[1]; back = true; }
      h.update(p.frame('breakdown', b, Math.min(0.63, b / 80), 1 / 60, { beatsLeft: left(b) }));
      const x = h as unknown as { great: number; greatS: number }, on = x.great < 1 ? x.greatS : 0, now = hiddenBy(h).bead;
      if (on > 0.03 && most < 0.03) from = x.great;
      most = Math.max(most, on);
      if (Math.abs(now - was) > 0.12) faults.push(name + ', beat ' + b.toFixed(1) + ': it covers ' + was.toFixed(2) + ', then ' + now.toFixed(2));
      was = now;
    }
    if (comes !== null && (most > 0.03) !== comes) faults.push(name + ': it ' + (comes ? 'does not come' : 'comes'));
    if (most > 0.03 && from > 0.05) faults.push(name + ': it begins ' + (100 * from).toFixed(0) + '% of its way along');
  };
  go('24 beats, and the decks fall silent on the 20th', 48, function (b) { return b < 20 ? 24 - b : null; }, false);
  go('24 beats, and the show leaves and runs on past its end', 48, function (b) { return Math.max(0, 24 - b); }, false);
  go('from the microphone, the decks take over on the 20th beat of 30', 30, function (b) { return b < 20 ? null : 30 - b; }, true);
  go('from the microphone, 200 beats', 200, function () { return null; }, true);
  go('44 beats, a hot cue of eight back from beat 24', 44, function (b) { return 44 - b; }, true, [24, 16]);
  go('30 beats, a hot cue of eight back from beat 24', 30, function (b) { return 30 - b; }, false, [24, 16]);
  assert.deepEqual(faults.slice(0, 8), []);
});
