// Liquid Metal: its story (every chapter a state that holds, any chapter after any other), its beat (the MUSIC's
// clock, never the scene's own count), its own exit and entrance in every chapter.
// Run with `npm test` (esbuild bundles this for node, then node --test runs it).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { AT_REST, Frame, Moment } from '../src/visualizer/scene';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';
import { ShadertoyDesc, ShadertoyScene } from '../src/visualizer/scenes/shadertoy-kit';
import { BASE, BEAT, Cdj, ms, Rig } from './cdj';
import { outOf } from '../src/visualizer/scenes/liquid-metal-horses';
import { POUR_FULL, Pose, barLinesAt, liquidMetal, poseOf, pourEdge, pourFront, pourSureAt, seenReach } from '../src/visualizer/scenes/liquid-metal';

const BPM = 132;
const COLORS = { a: new THREE.Color(1, 0.3, 0.8), b: new THREE.Color(0.2, 0.9, 1), c: new THREE.Color(0.4, 0, 1) };

function onFrame(s: ShadertoyScene): (f: Frame, s: ShadertoyScene) => void {
  return (s as unknown as { desc: ShadertoyDesc }).desc.onFrame as (f: Frame, s: ShadertoyScene) => void;
}

type Snap = Record<string, number[]>;
/** Every uniform of the scene, as numbers. */
function snapshot(s: ShadertoyScene): Snap {
  const out: Snap = {};
  Object.keys(s.uniforms).forEach(function (k) {
    const v = s.uniforms[k].value as number | { toArray(): number[] } | Array<{ toArray(): number[] }>;
    if (v instanceof THREE.Texture) return; // (a picture: no number of its own)
    out[k] = typeof v === 'number' ? [v] : Array.isArray(v) ? v.reduce(function (r: number[], x) { return r.concat(x.toArray()); }, []) : v.toArray();
  });
  // what the shader reads of the lists: only the first lmPushes and lmBeads
  out.lmPush = out.lmPush.slice(0, 4 * out.lmPushes[0]);
  out.lmBead = out.lmBead.slice(0, 4 * out.lmBeads[0]);
  return out;
}

type Change = Partial<Pick<Frame, 'exit' | 'arrive' | 'moment' | 'own' | 'moveBeats'>>;
type Part = [Chapter, number]; // a chapter and its beats
interface Play {
  bpm?: number; mic?: boolean; from?: number; variant?: number;
  /** How far the story's count of beats has slid against the music's own at this many beats from the start (the decks
   *  settle their offset; the engine nudges its phase). */
  slide?: (beat: number) => number;
  /** How far the music's own clock has been moved at this many beats from the start (a phase correction). */
  nudge?: (beat: number) => number;
  /** One frame that takes this many seconds more, from this beat on: [beat, seconds]. */
  hitch?: [number, number];
  /** The scene comes on this many beats into the first chapter. */
  late?: number;
  /** Where in a bar the kicks are, in beats (left out: one on every beat). */
  kicks?: number[];
  /** The change of show at this many beats from the start. */
  change?: (beat: number) => Change;
  /** Plays on a scene that has played before (it gets no enter()), in place of a fresh one. */
  scene?: ShadertoyScene;
  /** Reads each frame in place of keeping them all. */
  each?: (snap: Snap, f: Frame, i: number) => void;
}
/** Plays the chapters through a fresh scene as the page would, 60 frames a second. As the engine does, the bars and
 *  phrases count anew from each drop's first beat (beatIndex); beatPos runs on. */
function play(parts: Part[], o: Play = {}): Snap[] {
  {
    const s = o.scene || liquidMetal();
    const out: Snap[] = [];
    const bpm = o.bpm || BPM, start = o.from || 0, dt = 1 / 60;
    const total = parts.reduce(function (n, p) { return n + p[1]; }, 0);
    let origin = 0, travel = 50, kick = 0, was = NaN, last: Chapter | null = null, from: Chapter | null = null, lost = 0, wasPos = -Infinity;
    for (let i = 0; (i * dt + lost) * bpm / 60 < total; i++) {
      const long = o.hitch && lost === 0 && i * dt * bpm / 60 >= o.hitch[0] ? o.hitch[1] : 0;
      lost += long;
      const sec = i * dt + lost, beat = sec * bpm / 60;
      let k = 0, at = 0, drops = 0;
      while (k < parts.length - 1 && beat >= at + parts[k][1]) { if (parts[k][0] === 'drop') drops++; at += parts[k][1]; k++; }
      const late = k === 0 && o.late || 0, c = parts[k][0], len = parts[k][1] + late, b = beat - at + late;
      if (c === 'drop' || (k === 0 && c === 'peak')) drops++;
      let to: number | null = null;
      for (let j = k + 1, a = at + parts[k][1]; j < parts.length && to === null; j++) { if (parts[j][0] === 'drop') to = a - beat; a += parts[j][1]; }
      const entered = c !== last;
      if (entered) from = last;
      last = c;
      const pos = start + beat + (o.nudge ? o.nudge(beat) : 0), bi = Math.floor(pos + 1e-9), fb = Math.max(0, pos - bi), onBeat = was === was ? bi > was : fb < 0.05;
      was = was === was ? Math.max(was, bi) : bi; // (a clock nudged back over a beat has that beat once)
      if (entered && c === 'drop') origin = bi;
      const idx = bi - origin, inBar = ((idx % 4) + 4) % 4;
      const struck = !o.kicks ? onBeat : o.kicks.some(function (at) { return Math.floor((pos - origin - at) / 4 + 1e-9) > Math.floor((wasPos - origin - at) / 4 + 1e-9); });
      wasPos = pos;
      const quiet = c === 'breakdown', onKick = struck && !quiet, step = i === 0 ? 0 : dt + long;
      kick = onKick ? 1 : kick * Math.exp(-step * 9);
      const level = quiet ? 0.15 : c === 'build' ? 0.5 : 1;
      travel += step * bpm / 60 * Math.min(1, 0.12 + 0.9 * level);
      const story: Story = {
        chapter: c, p: Math.min(1, b / len), beatsIn: Math.max(0, b + (o.slide ? o.slide(beat) : 0)), beatsLeft: o.mic ? null : len - b, toDrop: o.mic ? null : to, drops, vocal: 0,
        source: o.mic ? 'microphone' : 'decks', entered, from,
      };
      const audio = {
        time: 10 + sec, dt: step, bpm, beatPos: pos, beatPhase: fb, beatIndex: idx, beatInBar: inBar, barPhase: (inBar + fb) / 4, beat: Math.exp(-fb * 5), kick,
        bass: 0.4, mid: 0.4, high: 0.4, level: 0.5, intensity: level, dropFlash: 0, micState: 'live', hasSignal: true, locked: true, confidence: 1,
        breakdown: quiet || c === 'build', onBeat, onKick, onBar: onBeat && inBar === 0, onPhrase: onBeat && idx % 16 === 0, onDrop: c === 'drop' && entered, onBreakdown: quiet && entered,
      } as unknown as AudioFrame;
      const f = Object.assign({ audio, t: sec, beats: beat, travel, dt: step, colors: COLORS, variant: o.variant === undefined ? Math.floor(pos / 16) : o.variant, story },
        AT_REST, o.change ? o.change(beat) : {}) as Frame;
      onFrame(s)(f, s);
      const snap = snapshot(s);
      if (o.each) o.each(snap, f, i); else out.push(snap);
    }
    return out;
  }
}
function finite(u: Snap): string[] { return Object.keys(u).filter(function (k) { return u[k].some(function (n) { return !Number.isFinite(n); }); }); }
/** A pass's source with its comments taken out. */
function passSource(id: string): string {
  return liquidMetal().passes.filter(function (p) { return p.id === id; })[0].material.fragmentShader.replace(/\/\/[^\n]*/g, '');
}
/** How often a pass's own code (not the kit's header) matches re. */
function ownCount(id: string, re: RegExp): number {
  const bare = new ShadertoyScene({ name: 'Bare', kind: 'both', bloom: 0, passes: (['A', 'B', 'C', 'image'] as const).map(function (p) {
    return { id: p, glsl: 'void mainImage(out vec4 c, in vec2 f) { c = vec4(0.0); }' };
  }) });
  const src = bare.passes.filter(function (p) { return p.id === id; })[0].material.fragmentShader.replace(/\/\/[^\n]*/g, '');
  return (passSource(id).match(re) || []).length - (src.match(re) || []).length;
}
const shove = function (fb: number): number { return 1 - Math.pow(1 - fb, 3) - fb; };
const ALL: Chapter[] = CHAPTERS.slice();

// ---- the beat ----

test('beat: the uniforms follow the live beat, whatever beat the scene came on at', function () {
  [0.25, 0, 0.7].forEach(function (phase) {
    const seen: string[] = [];
    [0, 5, 19, 200].forEach(function (cameOn) {
      const s = liquidMetal();
      const audio = {
        time: 0, dt: 1 / 60, bpm: 126, beatPos: 400 + phase, beatPhase: phase, beatIndex: 400, beatInBar: 0, barPhase: phase / 4, beat: Math.exp(-5 * phase), kick: 0,
        bass: 0, mid: 0, high: 0, level: 0, intensity: 0.8, dropFlash: 0, onBeat: phase === 0, onBar: phase === 0, onKick: false, onPhrase: false, onDrop: false,
      } as unknown as AudioFrame;
      onFrame(s)(Object.assign({ audio, t: cameOn / 2.1, beats: cameOn, travel: 100 + cameOn, dt: 1 / 60, colors: COLORS, variant: 0, story: STORY_AT_REST }, AT_REST) as Frame, s);
      seen.push(JSON.stringify(['lmFlow', 'lmSweep', 'lmLift', 'lmThump'].map(function (n) { return s.uniforms[n].value; })));
      assert.ok(Math.abs(s.uniforms.lmFlow.value - shove(phase) * 0.8) < 1e-9, 'on entry the stream is the shove at the music\'s beat phase');
    });
    assert.deepEqual(seen, seen.map(function () { return seen[0]; }));
  });
});

test('beat: no pass reads the scene\'s own beat count, and Buffer A drops no push on its first frames', function () {
  ['A', 'B', 'C', 'image'].forEach(function (id) { assert.equal(ownCount(id, /aphexBeats|aphexJourney/g), 0, 'pass ' + id); });
  assert.equal(ownCount('A', /\biFrame\b/g), 0, 'a guard on the first frames would drop the entry frame\'s pushes');
});

test('beat: the metal\'s stream, as drawn, never runs backwards and moves on every beat, in every chapter', function () {
  [120, 132, 150].forEach(function (bpm) {
    let prev = -1, beatStart = -1, least = Infinity, bi = NaN;
    play([['intro', 16], ['groove', 16], ['breakdown', 16], ['build', 16], ['drop', 16], ['peak', 16], ['outro', 16]], { bpm, from: 0.37, each: function (u, f) {
      const v = u.lmFlow[0];
      assert.ok(v >= prev, bpm + ' BPM: ran backwards at beat ' + f.beats.toFixed(2));
      if (f.audio.beatIndex !== bi) {
        if (beatStart >= 0) least = Math.min(least, v - beatStart);
        beatStart = v; bi = f.audio.beatIndex;
      }
      prev = v;
    } });
    assert.ok(least > 0.05, bpm + ' BPM: a beat passed with the stream at a standstill (' + least + ')');
  });
});

test('beat: every push into the ripples is bounded in every chapter, and the list of them never fills', function () {
  let most = 0;
  play([['intro', 64], ['groove', 128], ['breakdown', 128], ['build', 32], ['drop', 16], ['peak', 128], ['outro', 128]], { each: function (u, f) {
    most = Math.max(most, u.lmPushes[0]);
    let sum = 0;
    for (let i = 0; i < u.lmPushes[0]; i++) {
      sum += u.lmPush[i * 4 + 2];
      assert.ok(u.lmPush[i * 4 + 2] <= 1.6 + 1e-9 && u.lmPush[i * 4 + 3] > 0, 'a push: ' + u.lmPush.slice(i * 4, i * 4 + 4));
    }
    assert.ok(sum < 5, 'the pushes of one frame add up to ' + sum + ' at beat ' + f.beats.toFixed(2));
    assert.ok(u.lmThump[0] === 0 || f.audio.onBar, 'the letters thump on a bar line only');
  } });
  assert.ok(most > 0 && most < 16, 'the most pushes in a frame: ' + most);
});

test('beat: a groove\'s splashes land off the letters, over and under the H too; and so do the storm\'s', function () {
  (['groove', 'peak'] as Chapter[]).forEach(function (c) {
    let spots = 0, over = 0;
    play([[c, 700]], { each: function (u, f) {
      if (!f.audio.onKick) return;
      const x = u.lmFall[8], y = u.lmFall[9], bx = 1.05 * u.lmLetA[0], by = 0.2 * u.lmLetA[0]; // the newest kick's splash; the letters
      spots++;
      assert.ok(Math.abs(x) >= bx || Math.abs(y) >= by, c + ': a splash on the letters at ' + x + ', ' + y);
      if (Math.abs(x) < 0.12) over++;
    } });
    assert.ok(spots > 600 && over > spots * 0.02, c + ': ' + spots + ' spots, ' + over + ' over and under the H');
  });
});

/** Where a spot of the scene is on a 16:9 screen, 0..1 from the left and from the bottom, by the shader's camera. */
function onScreen(u: Snap, x: number, y: number, z: number): [number, number] {
  const [pitch, yaw, dist, ly] = u.lmCam, [lx, lz, roll] = u.lmCamB;
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
  const turn = function (v: number[]): number[] { return [cy * v[0] - sy * v[1], sy * v[0] + cy * v[1], v[2]]; };
  const fw = turn([0, sp, -cp]), up = turn([0, cp, sp]), rt = turn([1, 0, 0]), ro = turn([0, -dist * sp, dist * cp]);
  const d = [x - ro[0] - lx, y - ro[1] - ly, z - ro[2] - lz];
  const dot = function (a: number[]): number { return a[0] * d[0] + a[1] * d[1] + a[2] * d[2]; };
  const px = dot(rt) / dot(fw) / 0.6, py = dot(up) / dot(fw) / 0.6, cr = Math.cos(roll), sr = Math.sin(roll);
  return [(cr * px + sr * py) / (16 / 9) + 0.5, -sr * px + cr * py + 0.5];
}
/** The logo's box on the screen: [left, right, bottom, top]. */
function logoBox(u: Snap): number[] {
  const [S, stand, deep] = u.lmLetA, xs: number[] = [], ys: number[] = [];
  [-1, 1].forEach(function (lx) { [-0.2, 0.2].forEach(function (ly) {
    const p = onScreen(u, lx * S, ly * S * Math.cos(stand), deep + ly * S * Math.sin(stand));
    xs.push(p[0]); ys.push(p[1]);
  }); });
  return [Math.min.apply(null, xs), Math.max.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, ys)];
}
test('story: while it is there the logo is whole on the screen, small until the drop and big after it, its feet out of the metal', function () {
  const rows: Array<[string, Part[], number, number, number]> = [ // parts, from which beat, the narrowest and the widest it may be
    ['groove', [['groove', 128]], 8, 0.36, 0.56], ['first breakdown', [['breakdown', 160]], 0, 0.3, 0.56],
    ['second breakdown', [['drop', 16], ['breakdown', 200]], 32, 0.36, 0.62], ['the drop', [['drop', 16]], 4, 0.6, 0.96], ['the peak', [['drop', 16], ['peak', 128]], 28, 0.7, 0.96],
  ];
  rows.forEach(function ([name, parts, from, least, most]) {
    play(parts, { each: function (u, f, i) {
      const n = f.story.beatsIn, melts = f.story.chapter === 'breakdown' && n > 64 && n < 112; // (seen from above they melt away, see below)
      if (f.beats < from || i % 6 || melts || f.story.chapter === 'peak' && u.lmLetB[3] < 1) return;
      const [l, r, b, t] = logoBox(u), at = name + ' at beat ' + f.beats.toFixed(1) + ': ';
      assert.ok(l > 0.005 && r < 0.995 && b > 0.02 && t < 0.98, at + 'cut off, ' + [l, r, b, t].map(function (v) { return v.toFixed(2); }));
      assert.ok(r - l >= least && r - l <= most, at + ((r - l) * 100).toFixed(0) + '% of the width');
      if (u.lmLetA[1] > 1.5) assert.ok(u.lmLetA[2] - 0.2 * u.lmLetA[0] > 0, at + 'its feet are under the metal');
    } });
  });
});

test('story: a long chapter travels: its end is a place its beginning was not, in the same look', function () {
  const at = function (c: Chapter, p: number, beatsIn: number): Pose { return poseOf(Object.assign({}, STORY_AT_REST, { chapter: c, p, beatsIn, drops: c === 'peak' ? 1 : 0 }), 1).pose; };
  // the breakdown at beats 8 and 136 of 160 is in the same look; the others keep theirs by the phrase
  const rows: Array<[Chapter, Pose, Pose, Array<keyof Pose>]> = [
    ['breakdown', at('breakdown', 0.05, 8), at('breakdown', 0.85, 136), ['dawn', 'oil', 'swell']],
    ['groove', at('groove', 0.05, 8), at('groove', 0.95, 120), ['swell', 'lamps', 'bars']],
    ['peak', at('peak', 0.05, 8), at('peak', 0.95, 120), ['sea', 'clouds', 'lamps']],
    ['outro', at('outro', 0.3, 20), at('outro', 0.95, 120), ['dist']],
  ];
  rows.forEach(function ([c, a, b, keys]) { keys.forEach(function (k) { assert.ok(b[k] > a[k] * 1.12 && b[k] > a[k] + 0.008, c + ': ' + k + ' goes from ' + a[k] + ' to ' + b[k]); }); });
});

test('story: some drops of a breakdown fall close before the letters and hide a part of them for a moment, none falls on them but the one they melt under', function () {
  [[['breakdown', 160]], [['drop', 16], ['breakdown', 160]]].forEach(function (parts) {
    let hidden = 0, n = 0, since = NaN;
    play(parts as Part[], { each: function (u, f) {
      const b = f.story.beatsIn;
      if (f.story.chapter !== 'breakdown' || b % 32 < 14) return; // (once the camera stands in its look)
      const [l, r, lo, hi] = logoBox(u), S = u.lmLetA[0];
      let over = false;
      n++;
      for (let k = 0; k < 2; k++) {
        const [x, y, age, size] = u.lmFall.slice(k * 4, k * 4 + 4);
        if (size < 0.004 || age < -0.5 || age > 2.6 || u.lmLetB[3] < 0.5) continue;
        assert.ok(Math.abs(x) > S + 0.02 || Math.abs(y) > 0.08, 'a drop on the logo at ' + x + ', ' + y + ', beat ' + b.toFixed(1));
        const column = size * 4.6 * Math.sin(Math.PI * Math.min(1, Math.max(0, (age - 0.35) / 2.5))), top = onScreen(u, x, y, Math.max(column, 0.01));
        if (top[0] > l && top[0] < r && top[1] > lo + 0.2 * (hi - lo) && top[1] < hi + 0.1) over = true;
      }
      if (over) { hidden++; if (since !== since) since = f.beats; assert.ok(f.beats - since < 4, 'a column stands before them for more than a bar'); } else since = NaN;
    } });
    assert.ok(hidden / n > 0.05 && hidden / n < 0.4, 'before the letters in ' + (100 * hidden / n).toFixed(0) + '% of the frames');
  });
});
/** How far out of the metal the letters are, 0 (nothing of them is there) .. 1, and lit. */
function thereNow(u: Snap): number { return Math.min(1, Math.max(0, (u.lmLetA[2] + 0.2 * u.lmLetA[0]) / (0.4 * u.lmLetA[0]))); }
test('story: on every second phrase of the storm the great wave goes over the letters and takes them down, and they come up again', function () {
  let gone = 0, n = 0, since = NaN, times = 0, crest = 0;
  play([['drop', 16], ['peak', 112]], { each: function (u, f) {
    if (f.story.chapter !== 'peak') return;
    const there = thereNow(u), at = u.lmWave[0]; // (0: over the letters)
    n++;
    if (there === 0) { gone++; if (since !== since) { since = f.beats; times++; } assert.ok(f.beats - since < 9, 'they are down for more than two bars, from beat ' + since.toFixed(1)); } else since = NaN;
    if (Math.abs(at) < 0.05) crest = Math.max(crest, u.lmWave[1]);
    if (f.story.beatsIn < 16 || f.story.beatsIn % 32 < 16) assert.equal(there, 1, 'they are not whole at beat ' + f.story.beatsIn.toFixed(1));
  } });
  assert.equal(times, 3);
  assert.ok(gone / n > 0.08 && gone / n < 0.3, 'down for ' + (100 * gone / n).toFixed(0) + '% of the storm');
  assert.ok(crest > 0.26, 'the wave is ' + crest.toFixed(2) + ' high as it reaches them: they stand 0.27 high');
});
test('story: seen from above in a breakdown the letters melt into a line of light, that goes too, and they stand there again in the next look', function () {
  const at = function (inLook: number, drops: number): Pose { return poseOf(Object.assign({}, STORY_AT_REST, { chapter: 'breakdown', p: 0.5, beatsIn: 64 + 32 * inLook, drops }), 0).pose; };
  [0, 1].forEach(function (d) {
    assert.ok(at(0.05, d).deep === 0 && at(0.05, d).lit > 0.85 && at(0.05, d).outline === 0, 'they lie there');
    assert.ok(at(0.4, d).deep < -0.15 && at(0.4, d).lit < 0.01 && at(0.4, d).outline > 0.9, 'a line of light');
    assert.ok(at(0.75, d).outline === 0 && at(0.75, d).deep < -0.15, 'nothing');
    assert.ok(at(1.05, d).deep > 0.04 && at(1.05, d).stand > 1.5 && at(1.05, d).lit > 0.85, 'they stand again');
    assert.equal(at(0.4, d).trace, at(0.4, d).size, 'the line is where they lay');
  });
});

// ---- the story ----

/** What the picture is made of, without what may jump on a beat by design (beads, pushes, lightning, a splash), and
 *  how far each may move in one frame of 60 (radians, pool units, shares), away from the drop's first beat. */
const STEP: { [k: string]: number } = {
  lmCam: 0.05, lmCamB: 0.02, lmSea: 0.09, lmLetA: 0.05, lmLetB: 0.05, lmGiant: 0.05, lmLight: 0.1, lmOut: 0.06, lmPost: 0.05, lmDawn: 0.03,
};
ALL.forEach(function (from) {
  test('any chapter can follow ' + from + ': no jump but the drop\'s, nothing breaks, and it arrives where the chapter stands', function () {
    ALL.forEach(function (to) {
      if (to === from) return;
      [false, true].forEach(function (mic) {
        const label = from + ' to ' + to + (mic ? ' (microphone)' : '');
        let prev: Snap | null = null, end: Snap = {}, told: Story = STORY_AT_REST;
        play([[from, 21.3], [to, 24]], { mic, variant: 1, each: function (u, f) { // 21.3: a deck can jump off any beat
          assert.deepEqual(finite(u), [], label + ': not finite at beat ' + f.beats.toFixed(2));
          const was = prev;
          if (was && !(f.story.entered && to === 'drop')) Object.keys(STEP).forEach(function (k) {
            u[k].forEach(function (v, i) {
              if (k === 'lmOut' && i === 3) return; // the live beat's phase: it wraps
              assert.ok(Math.abs(v - was[k][i]) <= STEP[k], label + ': ' + k + '[' + i + '] jumps from ' + was[k][i].toFixed(3) + ' to ' + v.toFixed(3) + ' at beat ' + f.beats.toFixed(2));
            });
          });
          prev = u; end = u; told = f.story;
        } });
        // where it stands is the chapter's own place, wherever it came from
        const o = poseOf(told, 1).pose;
        const want: { [k: string]: number[] } = { lmLetA: [o.size, o.stand, o.deep, o.melt], lmLight: [o.lamps, o.glow, o.oil, o.clouds], lmOut: [o.trace, o.outline] };
        if (to === 'peak' && end.lmLetB[3] < 1) want.lmLetA = want.lmLetA.slice(0, 2); // (the great wave has them under just then)
        Object.keys(want).forEach(function (k) {
          want[k].forEach(function (v, i) { assert.ok(Math.abs(end[k][i] - v) < 0.015, label + ': ' + k + '[' + i + '] stands at ' + end[k][i].toFixed(3) + ', the chapter asks for ' + v.toFixed(3)); });
        });
      });
    });
  });
});

test('story: every chapter holds for four minutes: finite, never black, and something moves on every kick', function () {
  ALL.forEach(function (c) {
    if (c === 'drop') return; // 16 beats, always
    let kicks = 0, still = 0, light = Infinity;
    play([[c, 528]], { mic: true, each: function (u, f) {
      assert.deepEqual(finite(u), [], c + ' at beat ' + f.beats.toFixed(1));
      light = Math.min(light, u.lmLight[0] + u.lmLight[1] + u.lmLight[2] + u.lmOut[2]); // lamps, horizon, oil, light bars
      if (!f.audio.onKick) return;
      kicks++;
      if (u.lmPushes[0] === 0 || u.lmLift[0] < 0.05) still++; // a ring on the metal and the lights' lift
    } });
    assert.ok(light > 0.25, c + ': the studio goes dark (' + light + ')');
    if (c !== 'breakdown') assert.ok(kicks > 500 && still === 0, c + ': ' + still + ' of ' + kicks + ' kicks with nothing moving');
  });
});

test('story: odd ones: a chapter of no length, a build of two beats, a drop on the first frame, a second drop straight after one', function () {
  ALL.forEach(function (c) {
    const rows: Array<Partial<Story>> = [{ p: 0 }, { p: 1 }, { p: 0, beatsLeft: 0, toDrop: 0 }, { p: 1, beatsIn: 1e5 }, { p: 0.5, beatsIn: 3, drops: 4, toDrop: -0.001 }];
    rows.forEach(function (o) {
      const pose = poseOf(Object.assign({}, STORY_AT_REST, { chapter: c }, o), 0).pose;
      Object.keys(pose).forEach(function (k) { assert.ok(Number.isFinite(pose[k as keyof Pose]), c + ' ' + JSON.stringify(o) + ': ' + k); });
    });
  });
  const tracks: Part[][] = [[['breakdown', 8], ['build', 2], ['drop', 16]], [['drop', 16]], [['drop', 16], ['build', 8], ['drop', 16]]];
  tracks.forEach(function (parts) {
    let hits = 0, flash = 0;
    play(parts, { each: function (u, f) {
      assert.deepEqual(finite(u), []);
      if (f.story.entered && f.story.chapter === 'drop') {
        hits++;
        assert.ok(u.lmBolt[3] > 3, 'the flash is on the drop\'s first frame');
        assert.ok(u.lmPushes[0] > 0, 'and so is its push into the ripples');
      } else assert.ok(u.lmBolt[3] <= flash, 'one flash a drop: it only falls');
      flash = u.lmBolt[3];
    } });
    assert.equal(hits, parts.filter(function (p) { return p[0] === 'drop'; }).length);
  });
});

/** The parts of the picture that are a pose's own values, as the uniforms carry them. */
function carried(o: Pose): number[] { return [o.size, o.stand, o.melt, o.lamps, o.glow, o.oil, o.clouds, o.outline, o.bars, o.dof, o.focus, o.swell, o.sea]; }
function shownOf(u: Snap): number[] { return [u.lmLetA[0], u.lmLetA[1], u.lmLetA[3]].concat(u.lmLight, [u.lmOut[1], u.lmOut[2], u.lmPost[0], u.lmPost[1], u.lmSea[0], u.lmSea[1]]); }

test('story: between two chapters every value stays between where it was and where it goes', function () {
  ALL.forEach(function (from) {
    ALL.forEach(function (to) {
      if (to === from) return;
      let start: number[] = [], last: number[] = [], lines = 0, phase = -1;
      play([[from, 9.4], [to, 16]], { variant: 1, each: function (u, f) { // 9.4: off the bar, as a deck or the microphone may turn it
        const now = shownOf(u);
        lines = f.story.entered ? barLinesAt(f.story.beatsIn, f.audio.barPhase) : lines + (barBegan(f, phase) ? 1 : 0);
        phase = f.audio.barPhase;
        if (f.story.chapter === to) {
          if (f.story.entered) start = last;
          const goal = carried(poseOf(f.story, 1, 0, lines + phase).pose);
          now.forEach(function (v, i) {
            assert.ok(v >= Math.min(start[i], goal[i]) - 1e-9 && v <= Math.max(start[i], goal[i]) + 1e-9, from + ' to ' + to + ': value ' + i + ' is ' + v + ', from ' + start[i] + ' to ' + goal[i]);
          });
        }
        last = now;
      } });
    });
  });
});

test('story: a DJ loops and rolls the end of the build, then lets it drop: nothing flickers, jumps or piles up, and the drop is the drop', function () {
  const parts: Part[] = [['build', 32]];
  const s = liquidMetal();
  play(parts, { scene: s });
  // the loop: beats 30 to 32 of the build again and again, on a clock that runs on
  let t = 32 * 60 / BPM, pos = 32, prev = shownOf(snapshot(s));
  const frameAt = function (b: number, c: Chapter, entered: boolean): Snap {
    const story = Object.assign({}, STORY_AT_REST, { chapter: c, p: c === 'build' ? b / 32 : b / 16, beatsIn: b, beatsLeft: 1, toDrop: c === 'build' ? 32 - b : null, drops: c === 'build' ? 0 : 1, source: 'decks', entered, from: 'breakdown' });
    const fb = pos - Math.floor(pos);
    const audio = { time: t, dt: 1 / 60, bpm: BPM, beatPos: pos, beatPhase: fb, beatIndex: Math.floor(pos), beatInBar: Math.floor(pos) % 4, barPhase: (pos % 4) / 4, beat: 0.5, kick: 0.5,
      bass: 0.4, mid: 0.4, high: 0.4, level: 0.5, intensity: 0.6, dropFlash: 0, onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: c === 'drop' && entered } as unknown as AudioFrame;
    onFrame(s)(Object.assign({ audio, t, beats: pos, travel: 50 + pos, dt: 1 / 60, colors: COLORS, variant: 0, story }, AT_REST) as Frame, s);
    t += 1 / 60; pos += BPM / 3600;
    return snapshot(s);
  };
  // two beats eight times, then a beat, a half and a quarter, again and again: no light flickers, the great drop, once on
  // its way, does not climb back, and nothing jumps
  let low = Infinity;
  [2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25].forEach(function (len, loop) {
    for (let b = 32 - len; b < 32; b += BPM / 3600) {
      const u = frameAt(b, 'build', false), now = shownOf(u), was = prev;
      assert.deepEqual(finite(u), []);
      assert.ok(u.lmSea[2] < 0.2 && u.lmGiant[3] > 0.08 && u.lmGiant[3] < 0.16 && u.lmGiant[2] > 0, 'loop ' + loop + ': the spikes ' + u.lmSea[2] + ', the great drop ' + u.lmGiant);
      low = Math.min(low, u.lmGiant[2]);
      assert.ok(loop === 0 || u.lmGiant[2] < low + 0.1, 'loop ' + loop + ': the great drop climbed back to ' + u.lmGiant[2] + ' from ' + low);
      now.forEach(function (v, i) { assert.ok(Math.abs(v - was[i]) < 0.03, 'loop ' + loop + ' of ' + len + ' beats: value ' + i + ' jumps from ' + was[i] + ' to ' + v); });
      prev = now;
    }
  });
  const hit = frameAt(0, 'drop', true);
  assert.equal(hit.lmGiant[3], 0);
  assert.ok(hit.lmBolt[3] > 3);
  // and a roll of a quarter beat on the drop itself: its flash comes once a beat at most
  let flashes = 1, was = hit.lmBolt[3], since = 0;
  for (let roll = 0; roll < 16; roll++) for (let b = 0; b < 0.25; b += BPM / 3600) {
    const now = frameAt(b, 'drop', false).lmBolt[3];
    since += BPM / 3600;
    if (now > was) { flashes++; assert.ok(since >= 0.95, 'two flashes ' + since.toFixed(2) + ' beats apart'); since = 0; }
    was = now;
  }
  assert.ok(flashes >= 3 && flashes <= 5, 'flashes in four beats of rolls: ' + flashes);
});

test('story: a scene the page comes back to without enter() plays exactly as a new one', function () {
  const s = liquidMetal();
  play([['groove', 21.7], ['breakdown', 9], ['build', 8], ['drop', 9.3]], { scene: s });
  (['intro', 'groove', 'breakdown', 'drop', 'peak'] as Chapter[]).forEach(function (c) {
    assert.deepEqual(play([[c, 6]], { scene: s }), play([[c, 6]]), c);
  });
  // and when it comes back in the middle of a strike of the storm, it left in that very strike
  assert.ok(play([['peak', 6]], { scene: s, from: 32, mic: true }).some(function (u) { return u.lmCrown[1] > 0.1; }), 'a strike');
  assert.deepEqual(play([['peak', 6]], { scene: s, from: 35.3, mic: true }), play([['peak', 6]], { from: 35.3, mic: true }), 'in the middle of a strike');
});

test('story: lightning strikes on a bar line, every second bar from the drop, every one near the end, wherever in the count the drop fell', function () {
  let last = 0, from = 0;
  const hits: number[] = [];
  play([['groove', 13], ['drop', 16], ['peak', 40]], { each: function (u, f) {
    if (f.story.entered && f.story.chapter === 'drop') from = f.beats;
    if (u.lmBolt[1] > last) { assert.ok(f.audio.onBar, 'a bolt off the bar line at beat ' + f.beats.toFixed(2)); hits.push(Math.round((f.beats - from) / 4)); }
    last = u.lmBolt[1];
  } });
  assert.ok(hits.length >= 4, 'bolts: ' + hits);
  hits.forEach(function (bar) { assert.ok(bar % 2 === 0 || bar >= 4 + 0.7 * 10, 'a bolt in bar ' + bar); }); // (on every bar line near the storm's end)
});

test('story: the build is one rise, and the great drop is down on the drop\'s first beat', function () {
  let last: Pose | null = null;
  for (let p = 0; p <= 1.0001; p += 0.125) { // on the bar lines of a build of 32 beats
    const pose = poseOf(Object.assign({}, STORY_AT_REST, { chapter: 'build', p, beatsIn: p * 32 }), 0).pose, was = last;
    if (was) (['spikes', 'giant', 'lean', 'reach'] as const).forEach(function (k) { assert.ok(pose[k] >= was[k], k + ' at p ' + p); });
    last = pose;
  }
  // known from the decks, the great drop falls over the last beats and is down on the drop's first
  let before: number[] = [], after: number[] = [];
  play([['build', 16], ['drop', 1]], { each: function (u, f) { if (f.story.chapter === 'build') before = u.lmGiant; else after = u.lmGiant; } });
  assert.ok(before[2] < 0.12 && before[3] > 0.1, 'it is nearly down just before the drop: ' + before);
  assert.equal(after[3], 0, 'and gone after it hit');
  // from the microphone nobody knows the beat: it hangs, however long p waits at 1
  assert.ok(poseOf(Object.assign({}, STORY_AT_REST, { chapter: 'build', p: 1, beatsIn: 60 }), 0).pose.high > 0.3);
});

test('story: a drop changes the scene for good, and the second breakdown, build and storm are bigger than the first', function () {
  const at = function (c: Chapter, drops: number): Pose { return poseOf(Object.assign({}, STORY_AT_REST, { chapter: c, drops, beatsIn: 20, p: 0.5 }), 0).pose; };
  assert.ok(at('groove', 0).size < 0.3 && at('breakdown', 1).size < 0.35 && at('build', 1).lit === 0 && at('peak', 1).size >= 0.5, 'small letters through the story, giant ones from the drop');
  assert.ok(at('breakdown', 1).size > at('breakdown', 0).size && at('build', 1).spikes > at('build', 0).spikes && at('peak', 2).sea > at('peak', 1).sea);
});

test('story: the march begins above all that stands (lmBake.w): the pool, the spikes, the crown, the columns', function () {
  play([['groove', 24], ['breakdown', 40], ['build', 32], ['drop', 16], ['peak', 32], ['outro', 24]], { each: function (u, f) {
    const top = u.lmBake[3];
    const pool = u.lmSea[0] * 0.48 + u.lmSea[1] * 1.55 + u.lmSea[2] * (1.25 + u.lmSpike[2] + 1.25 * (1 - u.lmSpike[3])) + u.lmWave[1] + u.lmRing[1] + 0.012;
    assert.ok(top >= pool, 'the pool stands at ' + pool + ', the march begins at ' + top + ' (beat ' + f.beats.toFixed(1) + ')');
    assert.ok(u.lmCrown[1] === 0 || top >= u.lmCrown[1] * 1.34 + 0.02, 'the crown at beat ' + f.beats.toFixed(1));
    for (let i = 0; i * 4 < u.lmFall.length; i++) if (u.lmFall[i * 4 + 2] > 0.35 && u.lmFall[i * 4 + 2] < 2.85) assert.ok(top >= u.lmFall[i * 4 + 3] * 5.3, 'a column');
  } });
});

test('story: the camera never goes under the metal, and nothing that stands or falls is gone in one frame, from any chapter to any', function () {
  ALL.forEach(function (from) {
    ALL.forEach(function (to) {
      if (to === from) return;
      const label = from + ' to ' + to;
      let was: Snap | null = null;
      play([[from, 9.4], [to, 20]], { variant: 3, each: function (u, f) {
        const z = u.lmCam[2] * Math.cos(u.lmCam[0]) + u.lmCamB[1];
        // (the great wave of a phrase as high as it is where the camera is; the build's mound is in the middle, far from it)
        const camY = u.lmCam[3] - Math.cos(u.lmCam[1]) * Math.sin(u.lmCam[0]) * u.lmCam[2], off = (camY - u.lmWave[0]) / u.lmWave[2];
        const crest = u.lmSea[0] * 0.48 + u.lmSea[1] * 1.05 + u.lmWave[1] * Math.exp(-off * off / 1.7) + u.lmSea[2] * (1.25 + u.lmSpike[2]) + 0.012;
        assert.ok(z > crest + 0.03, label + ': the camera at ' + z.toFixed(3) + ', the metal up to ' + crest.toFixed(3) + ' at beat ' + f.beats.toFixed(1));
        const last = was;
        if (last && !(f.story.entered && to === 'drop')) {
          assert.ok(last.lmCrown[1] - u.lmCrown[1] < 0.05, label + ': the crown falls from ' + last.lmCrown[1] + ' to ' + u.lmCrown[1] + ' in a frame');
          for (let i = 0; i < 2; i++) { // a drop in the air (its age under 0) keeps falling or fades; it never blinks out
            if (last.lmFall[i * 4 + 2] < 0 && last.lmFall[i * 4 + 3] > 0.004) assert.ok(u.lmFall[i * 4 + 3] > 0, label + ': a falling drop is gone in a frame');
          }
        }
        was = u;
      } });
    });
  });
});

/** Beads well up in the air on frame `was` that have no bead near where they were on frame `now`. */
function blinkedOut(was: Snap, now: Snap): number {
  let n = 0;
  for (let i = 0; i < was.lmBeads[0]; i++) {
    const [x, y, z, r] = was.lmBead.slice(i * 4, i * 4 + 4);
    if (r < 0.003 || z < 0.03) continue; // about to land, or as good as gone
    let near = false;
    for (let j = 0; j < now.lmBeads[0] && !near; j++) near = Math.hypot(now.lmBead[j * 4] - x, now.lmBead[j * 4 + 1] - y, now.lmBead[j * 4 + 2] - z) < 0.045;
    if (!near) n++;
  }
  return n;
}
test('story: nothing in the air blinks out, however a chapter is left or a move begins and ends', function () {
  let seen = 0;
  ALL.forEach(function (from) {
    ALL.forEach(function (to) {
      if (to === from) return;
      let was: Snap | null = null;
      play([[from, 5.4], [to, 6]], { variant: 3, each: function (u, f) { // (the drop's first frame is a cut: it hits)
        if (was && !(to === 'drop' && f.story.entered)) { seen += was.lmBeads[0]; const n = blinkedOut(was, u); assert.equal(n, 0, from + ' to ' + to + ': ' + n + ' beads gone in one frame at beat ' + f.beats.toFixed(2)); }
        was = u;
      } });
    });
    (['exit', 'arrive'] as const).forEach(function (side) {
      let was: Snap | null = null;
      const change = function (beat: number): Change {
        const v = (beat - 2) / 4, own = { own: true, moment: 'phrase' as Moment, moveBeats: 4 };
        return side === 'exit' ? (beat < 2 ? {} : Object.assign({ exit: Math.min(1, v) }, own)) : beat >= 6 ? {} : Object.assign({ arrive: Math.max(0, v) }, own);
      };
      play([[from, 9]], { change, each: function (u, f) {
        if (was) assert.equal(blinkedOut(was, u), 0, from + ', its own ' + side + ': beads gone in one frame at beat ' + f.beats.toFixed(2));
        was = u;
      } });
    });
  });
  assert.ok(seen > 1000, 'beads seen: ' + seen);
});

test('story: it declares that it tells its own, and draws its own drop', function () {
  assert.deepEqual(liquidMetal().story, { drop: 'own' });
  assert.ok(ownCount('C', /lmBolt/g) > 0);
});

// ---- WHEN is the music's clock (round 2 of the read, its findings 1 and 2) ----
// A chapter can begin anywhere in a bar: from the microphone, a key, a deck that takes over, a track with a pickup. A
// count from its beginning says how far it is, never when something happens: whatever steps with the beat or the bar steps
// on the frame where the music's own bar begins, once.

/** The frames where the music's bar began. */
function barBegan(f: Frame, was: number): boolean { return was >= 0 && f.audio.barPhase < was - 0.5; }
/** A chapter begun at each half beat of a bar and at four phases of a beat; and the same with the story's count sliding. */
const BEGUN: Array<{ from: number; slide?: (beat: number) => number; name: string }> = [];
for (let half = 0; half < 8; half++) [0, 0.1, 0.25, 0.4].forEach(function (ph) {
  const from = half / 2 + ph;
  BEGUN.push({ from, name: 'begun ' + from.toFixed(2) + ' beats into a bar' });
  if (half % 4 === 0) BEGUN.push({ from, slide: function (b) { return 0.3 * Math.sin(b * 0.9) + 1e-9 * Math.sin(b * 700); }, name: 'begun ' + from.toFixed(2) + ' beats into a bar, the count sliding' });
});

test('clock: the build pushes its spikes where the bar begins, and nowhere else, wherever the build began', function () {
  BEGUN.forEach(function (o) {
    let last = 0, phase = -1, pushes = 0, bars = 0;
    play([['build', 32]], { mic: true, from: o.from, slide: o.slide, each: function (u, f) {
      const spikes = u.lmSea[2], bar = barBegan(f, phase);
      if (f.beats > 9) { // (once it has glided in)
        if (bar) bars++;
        if (spikes > last * 1.08) { pushes++; assert.ok(bar, o.name + ': the spikes jump from ' + last.toFixed(4) + ' to ' + spikes.toFixed(4) + ' at bar phase ' + f.audio.barPhase.toFixed(2)); }
      }
      last = spikes; phase = f.audio.barPhase;
    } });
    assert.ok(bars >= 4 && pushes === bars, o.name + ': ' + pushes + ' pushes in ' + bars + ' bars');
  });
});

test('clock: a falling drop falls once, lands once and lands where the bar begins, wherever its chapter began', function () {
  (['intro', 'breakdown', 'outro'] as Chapter[]).forEach(function (c) {
    BEGUN.forEach(function (o) {
      const label = c + ' ' + o.name, was: Array<number[] | null> = [null, null], landed: number[] = [];
      let phase = -1;
      play([[c, 56]], { from: o.from, slide: o.slide, each: function (u, f) {
        const bar = barBegan(f, phase);
        for (let k = 0; k < 2; k++) {
          const [x, y, age, size] = u.lmFall.slice(k * 4, k * 4 + 4), w = was[k];
          if (w && w[3] > 0.003 && size > 0.003 && Math.abs(age - w[2]) > 0.2) assert.ok(w[2] > 2.8 && age < -2, label + ': drop ' + k + ' jumps from age ' + w[2].toFixed(2) + ' to ' + age.toFixed(2) + ' at beat ' + f.beats.toFixed(2));
          if (w && w[2] < 0 && age >= 0 && age < 1 && size > 0.003) {
            assert.ok(bar, label + ': drop ' + k + ' lands at bar phase ' + f.audio.barPhase.toFixed(2));
            if (k === 0) landed.push(f.beats);
          }
          was[k] = [x, y, age, size];
        }
        // the push of a landing is there on that frame and on no other
        let hard = 0;
        for (let i = 0; i < u.lmPushes[0]; i++) if (Math.abs(u.lmPush[i * 4 + 3] - 2.6) < 1e-9) hard++;
        if (hard) assert.ok(bar, label + ': a landing pushes the metal at bar phase ' + f.audio.barPhase.toFixed(2));
        assert.ok(hard <= 1 || c === 'breakdown', label + ': ' + hard + ' landings in a frame');
        phase = f.audio.barPhase;
      } });
      const every = c === 'outro' ? 16 : 8;
      assert.ok(landed.length >= (c === 'outro' ? 2 : 6), label + ': landings at ' + landed.map(function (v) { return v.toFixed(1); }));
      assert.ok(landed[0] < (c === 'outro' ? 16 : 7), label + ': the first lands at beat ' + landed[0].toFixed(1));
      for (let i = 1; i < landed.length; i++) assert.ok(Math.abs(landed[i] - landed[i - 1] - every) < 0.1, label + ': landings at ' + landed.map(function (v) { return v.toFixed(1); }));
    });
  });
});

test('clock: the breakdown changes its look, and the storm strikes, flashes, thumps and sends its great wave, where a bar begins', function () {
  BEGUN.forEach(function (o) {
    let phase = -1, near = 9, last: Snap | null = null, looks = 0;
    // the third look lies the letters down: the first frame they lean is the frame after the look changed
    play([['breakdown', 70]], { from: o.from, slide: o.slide, each: function (u, f) {
      near = barBegan(f, phase) ? 0 : near + 1;
      if (last && last.lmLetA[1] === Math.PI / 2 && u.lmLetA[1] < Math.PI / 2) { looks++; assert.ok(near <= 2, o.name + ': the look changes at bar phase ' + f.audio.barPhase.toFixed(2)); }
      last = u; phase = f.audio.barPhase;
    } });
    assert.equal(looks, 1, o.name + ': the look from above');
    let strikes = 0, bolts = 0;
    last = null; phase = -1;
    play([['peak', 68]], { from: o.from, slide: o.slide, each: function (u, f) {
      const bar = barBegan(f, phase), w = last;
      if (w) {
        if (u.lmBolt[3] > w.lmBolt[3]) { strikes++; assert.ok(bar, o.name + ': the storm strikes at bar phase ' + f.audio.barPhase.toFixed(2)); }
        if (u.lmBolt[1] > w.lmBolt[1]) { bolts++; assert.ok(bar, o.name + ': lightning at bar phase ' + f.audio.barPhase.toFixed(2)); }
        if (u.lmThump[0] > 0) assert.ok(bar, o.name + ': the letters thump at bar phase ' + f.audio.barPhase.toFixed(2));
        if (u.lmWave[0] > w.lmWave[0] + 1) assert.ok(bar, o.name + ': the great wave sets off at bar phase ' + f.audio.barPhase.toFixed(2));
        if (u.lmRing[0] < w.lmRing[0] - 0.5) assert.ok(bar, o.name + ': the ring sets off at bar phase ' + f.audio.barPhase.toFixed(2));
      }
      last = u; phase = f.audio.barPhase;
    } });
    assert.ok(strikes >= 1 && strikes <= 3 && bolts > 5, o.name + ': ' + strikes + ' strikes, ' + bolts + ' bolts');
  });
});

test('clock: a drop in the air when its chapter is left lands where the bar begins, once, through a long frame and a nudge of the clock', function () {
  const runs: Array<[string, Play]> = [
    ['the clock runs on', {}], ['the story\'s count slides', { slide: function (b) { return 0.3 * Math.sin(b * 0.9); } }],
    ['a frame of a quarter second', { hitch: [11.45, 0.25] }], ['the clock is nudged on', { nudge: function (b) { return 0.2 * smooth01((b - 10) / 2); } }], ['the clock is nudged back', { nudge: function (b) { return -0.2 * smooth01((b - 10) / 2); } }],
  ];
  (['intro', 'breakdown', 'outro'] as Chapter[]).forEach(function (a) { ALL.forEach(function (b) {
    if (a === b || b === 'drop') return; // (the drop's first beat is a cut)
    [8.8, 9.7, 10.5, 11.4].forEach(function (turn) { runs.forEach(function ([name, o]) { // each has a drop that lands on the bar line at beat 12
      const label = a + ' to ' + b + ' at beat ' + turn + ', ' + name + ': ';
      let w: number[] | null = null, phase = -1, landed = 0;
      play([[a, turn], [b, 4]], Object.assign({}, o, { each: function (u: Snap, f: Frame) {
        const bar = barBegan(f, phase), age = u.lmFall[2], size = u.lmFall[3];
        if (w && w[2] < 0 && age >= 0 && age < 1 && size > 0.003) { assert.ok(bar, label + 'it lands at bar phase ' + f.audio.barPhase.toFixed(3)); if (f.beats > turn) landed++; }
        if (w && w[2] < 0 && size > 0.003 && f.dt < 0.02) assert.ok(age > w[2] && age - w[2] < 0.1, label + 'its fall jumps from ' + w[2].toFixed(2) + ' to ' + age.toFixed(2));
        for (let i = 0; i < u.lmPushes[0]; i++) if (Math.abs(u.lmPush[i * 4 + 3] - 2.6) < 1e-9) assert.ok(bar, label + 'its landing pushes the metal at bar phase ' + f.audio.barPhase.toFixed(3));
        w = u.lmFall.slice(0, 4); phase = f.audio.barPhase;
      } }));
      if (b === 'intro' || b === 'breakdown' || b === 'outro') assert.equal(landed, 1, label + 'landings');
    }); });
  }); });
});

test('clock: a scene that comes on in the middle of a chapter counts its bars as one that was there from its beginning', function () {
  (['intro', 'breakdown', 'outro'] as Chapter[]).forEach(function (c) { [0, 1, 2, 3].forEach(function (from) {
    // where the drops land, and where the breakdown looks from above and back, in the music's beats
    const seen = function (late: number): number[] {
      const at: number[] = [];
      let w: Snap | null = null;
      play([[c, 76 - late]], { from: from + late, late, each: function (u, f) {
        const beat = f.audio.beatPos - from, v = w;
        if (v && beat > 10.5) { // (a drop that would be in sight already as the scene comes on is left out)
          for (let k = 0; k < 2; k++) if (v.lmFall[k * 4 + 2] < 0 && u.lmFall[k * 4 + 2] >= 0 && u.lmFall[k * 4 + 2] < 1 && u.lmFall[k * 4 + 3] > 0.003) at.push(Math.round(beat * 4) / 4);
          if (c === 'breakdown' && (v.lmLetA[1] === Math.PI / 2) !== (u.lmLetA[1] === Math.PI / 2)) at.push(-Math.round(beat * 4) / 4);
        }
        w = u;
      } });
      return at;
    };
    const whole = seen(0);
    assert.ok(whole.length >= (c === 'outro' ? 3 : 7), c + ' begun ' + from + ' beats into a bar: ' + whole);
    [0.3, 1, 2, 3, 3.6, 4, 5, 6, 7, 7.9].forEach(function (late) { assert.deepEqual(seen(late), whole, c + ' begun ' + from + ' beats into a bar, the scene comes on ' + late + ' beats later'); });
  }); });
});

/** The strikes of a run: where, how bright, and each held to be whole: its flash, its broad push and its crown together, the
 *  crown to its full height and down again; and no crown without a flash, nor one that jumps. */
class Strikes {
  at: number[] = []; bright: number[] = []; chapter: Chapter[] = [];
  private flash = 0; private crown = 0; private top = 0; private since = Infinity;
  frame(label: string, u: Snap, f: Frame, where: number): void {
    const c = u.lmCrown[1], storm = f.story.chapter === 'peak', here = label + ', ' + f.story.chapter + ' at ' + where.toFixed(2) + ': ';
    this.since += f.dt * f.audio.bpm / 60;
    if (u.lmBolt[3] > this.flash + 0.01) {
      let broad = 0;
      for (let i = 0; i < u.lmPushes[0]; i++) if (u.lmPush[i * 4 + 3] === 90) broad++;
      assert.equal(broad, 1, here + 'a strike pushes the whole pool, once');
      if (storm) { assert.ok(f.audio.onBeat && f.audio.beatIndex % 16 === 0, here + 'a strike off a phrase line'); assert.ok(this.since >= 7.4, here + 'a strike ' + this.since.toFixed(2) + ' beats after the last'); }
      this.at.push(where); this.bright.push(u.lmBolt[3]); this.chapter.push(f.story.chapter);
      this.since = 0; this.top = 0;
    } else if (storm) {
      assert.ok(c <= this.crown + 1e-9 || this.since < 7.6, here + 'the crown rises to ' + c.toFixed(3) + ' without its flash');
      assert.ok(Math.abs(c - this.crown) < 0.03, here + 'the crown jumps from ' + this.crown.toFixed(3) + ' to ' + c.toFixed(3));
      this.top = Math.max(this.top, c);
      if (this.since > 3 && this.since < 3.1 && this.chapter[this.chapter.length - 1] === 'peak') assert.ok(this.top > 0.12, here + 'a strike whose crown came to ' + this.top.toFixed(3) + ' only');
    }
    this.flash = u.lmBolt[3]; this.crown = c;
  }
}
test('clock: from the microphone the storm strikes on every second phrase line from the drop, whole or not at all, wherever it began', function () {
  const run = function (label: string, parts: Part[], o: Play): number[] {
    const k = new Strikes();
    play(parts, Object.assign({ mic: true }, o, { each: function (u: Snap, f: Frame) { k.frame(label, u, f, f.beats); } }));
    return k.at.map(Math.round);
  };
  assert.deepEqual(run('after a drop', [['drop', 16], ['peak', 90]], {}), [0, 32, 64, 96]);
  // begun on a line, just after and long after it
  [0, 0.1, 0.3, 0.45, 0.6, 2, 13].forEach(function (after) {
    const lines = [0, 32, 64].map(function (n) { return Math.round(n - after); }).filter(function (n, i) { return (i > 0 || after === 0) && n < 60; });
    assert.deepEqual(run('begun ' + after + ' beats after a line', [['peak', 60]], { from: 32 + after }), lines, 'begun ' + after + ' beats after a line');
  });
  // the clock is nudged back over the line just after the storm began, or struck
  assert.deepEqual(run('nudged back', [['peak', 60]], { from: 0.06, nudge: function (b) { return -0.05 * smooth01((b - 0.05) * 4); } }), [32]);
  assert.deepEqual(run('nudged back', [['peak', 60]], { from: 31.98, nudge: function (b) { return -0.05 * smooth01((b - 0.05) * 4); } }), [0, 32]);
});

/** The scene on the page's own clock with a CDJ playing the made-up track of cdj.ts (its drop at beat 160, its storm from 176
 *  to 224, then a breakdown): from this beat of it on, with a loop, or a jump when it reaches a beat. */
function onDeck(label: string, from: number, beats: number, o: { loop?: [number, number]; jump?: [number, number]; phase?: number } = {}): Strikes {
  const r = new Rig({}, ['Liquid Metal']), s = liquidMetal(), c = new Cdj(1), k = new Strikes();
  (r.director.cur.scene as unknown as { story: { drop: 'own' } }).story = s.story;
  c.precisePhase += o.phase || 0;
  c.load(BASE, 0.05, ms(from), true);
  c.onAir = c.master = true;
  if (o.loop) c.loop = [ms(o.loop[0]), ms(o.loop[1])];
  r.cdjs.push(c);
  let jump = o.jump;
  r.each = function () {
    if (!r.lead) return;
    const f = r.director.cur.frame as Frame, at = (c.ms - BASE.beats[0].ms) / BEAT;
    onFrame(s)(f, s);
    k.frame(label, snapshot(s), f, at);
    if (jump && at >= jump[0]) { c.ms = ms(jump[1]); jump = undefined; }
  };
  r.run(beats * BEAT / 1000);
  return k;
}
test('clock: from the decks too, through loops, rolls and jumps: a strike is whole, and none is where the deck may not have played on', function () {
  const near = function (k: Strikes, want: number[], label: string): void {
    assert.ok(k.at.length === want.length && want.every(function (w, i) { return Math.abs(k.at[i] - w) < 0.25; }), label + ': strikes at ' + k.at.map(function (v) { return v.toFixed(2); }) + ', not at ' + want);
  };
  [0, 0.009, 0.018, 0.027].forEach(function (phase) {
    // it plays on: the drop, the second phrase line from it, and nothing as the breakdown begins
    const on = onDeck('it plays on', 152, 100, { phase });
    near(on, [160, 192], 'it plays on');
    assert.ok(on.bright[0] > 3 && on.bright[1] < 2);
    // the whole drop looped: its bang, whole, on every turn; its last bars looped: nothing more
    const drops = onDeck('the drop looped', 152, 70, { loop: [160, 176], phase });
    assert.ok(drops.at.length === 4 && drops.bright.every(function (v) { return v > 3; }), 'the drop looped: flashes of ' + drops.bright.map(function (v) { return v.toFixed(1); }));
    [168, 172, 174, 175].forEach(function (a) { near(onDeck('the drop from ' + a + ' looped', 165, 40, { loop: [a, 176], phase }), [], 'the drop from ' + a + ' looped'); });
    // the storm's own loops: one strike a turn where the line is in it, never two within eight beats
    near(onDeck('its first eight bars looped', 170, 100, { loop: [176, 208], phase }), [192, 192, 192], 'its first eight bars looped');
    near(onDeck('its first two bars looped', 170, 60, { loop: [176, 184], phase }), [], 'its first two bars looped');
    [[176, 192], [184, 192], [188, 192], [190, 192], [191, 192], [192, 196], [192, 193], [208, 224], [220, 224]].forEach(function (loop) { // (Strikes holds each to be whole)
      onDeck('beats ' + loop + ' looped', loop[0] - 4, 60, { loop: loop as [number, number], phase });
    });
    // it jumps, on and back, from between two strikes and out of one, also when the scene came on late in the storm
    [[210, 186], [200, 180], [194, 186], [193.5, 200], [180, 200], [195, 193], [180, 193], [199, 190]].forEach(function ([a, b]) { [177, 192.5].forEach(function (from) {
      if (from >= a) return;
      const k = onDeck('it jumps from ' + a + ' to ' + b, from, a - from + 26, { jump: [a, b], phase }), before = from < 191 && a > 192;
      const again = b < 192 && !(before && a - 192 + 192 - b < 7.5);
      near(k, (before ? [192] : []).concat(again ? [192] : []), 'from ' + from + ', it jumps from ' + a + ' to ' + b);
    }); });
  });
});

// ---- Nothing is cut off by a limit it has not reached (round 2 of the read, its finding 3) ----

/** A scalar helper of the shader (`float name(float a){ return ...; }`) as a function here. */
function shaderScalar(name: string): (a: number) => number {
  const m = new RegExp('float ' + name + '\\(float a\\)\\{ return ([^;]*); \\}').exec(passSource('C'));
  assert.ok(m, 'the shader has no ' + name + '(age)');
  const clamp = function (x: number, a: number, b: number): number { return Math.min(b, Math.max(a, x)); };
  const smoothstep = function (a: number, b: number, x: number): number { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  // eslint-disable-next-line no-new-func
  const fn = new Function('a', 'sin', 'min', 'max', 'clamp', 'smoothstep', 'pow', 'return ' + m![1]) as (...v: unknown[]) => number;
  return function (a) { return fn(a, Math.sin, Math.min, Math.max, clamp, smoothstep, Math.pow); };
}
test('limits: what a drop leaves in the air is gone, or not there yet, where the shader starts and stops to draw it', function () {
  const src = passSource('C');
  const limits = function (of: string): number[] { return (/f\.z <= ([.\d]+) \|\| f\.z >= ([.\d]+)\) continue;/.exec(src.slice(src.indexOf('float ' + of + '('))) || []).slice(1).map(Number); };
  const [from, to] = limits('standing'), [first, last] = limits('splashes'), wall = shaderScalar('wallHigh');
  assert.ok(first === 0 && last > 1, 'the small crown\'s limits as the shader has them: ' + [first, last]);
  assert.ok(wall(first) < 1e-6 && wall(last) < 0.02, 'the small crown is ' + wall(first) + ' high as it starts and ' + wall(last) + ' as it ends');
  for (let a = first; a < last; a += 0.01) assert.ok(Math.abs(wall(a + 0.01) - wall(a)) < 0.12, 'the small crown jumps at age ' + a.toFixed(2));
  const until = Number((/f\.z >= ([.\d]+)\) continue;\s*float z = /.exec(src.replace(/\/\/[^\n]*/g, '')) || [])[1]);
  assert.ok(from > 0 && to > from && until > 0, 'the limits as the shader has them: ' + [from, to, until]);
  // in the drop's own size: how high the column and the bead stand, how wide they are
  const rows: Array<[string, number, number]> = [
    ['the column as it starts', shaderScalar('columnWide')(from), 0.02], ['the column as it ends', shaderScalar('columnWide')(to), 0.02],
    ['the bead as it starts', shaderScalar('beadWide')(from), 0.02], ['the bead as it ends', shaderScalar('beadWide')(to), 0.02],
    ['the falling drop as it goes under', shaderScalar('dropWide')(until), 0.02],
  ];
  rows.forEach(function ([name, wide, most]) { assert.ok(wide >= 0 && wide <= most, name + ' is still ' + wide.toFixed(2) + ' of the drop wide'); });
  assert.ok(shaderScalar('columnWide')(2.75) < 1e-9 && shaderScalar('beadWide')(2.75) < 1e-9 && shaderScalar('beadHigh')(2.75) < 0, 'nothing from 2.75 on, the bead back in the pool');
  const bead = shaderScalar('beadHigh');
  assert.ok(bead(to) < 0, 'the bead ends ' + bead(to).toFixed(2) + ' drops over the pool');
  for (let a = from; a < to; a += 0.01) assert.ok(Math.abs(bead(a + 0.01) - bead(a)) < 0.12, 'the bead jumps at age ' + a.toFixed(2));
});

test('limits: the drops that fall off the wet letters are of their full size, but for the few that come and go with the wet', function () {
  // the second breakdown's letters stand as wet as 0.5, and nothing else is in the air
  const wide: number[] = [];
  let was: Snap | null = null;
  play([['drop', 16], ['breakdown', 60]], { each: function (u, f) {
    const w = was;
    was = u;
    if (!w || f.beats < 36) return;
    for (let i = 0; i < u.lmBeads[0]; i++) for (let j = 0; j < w.lmBeads[0]; j++) {
      const [x, y, z, r] = u.lmBead.slice(i * 4, i * 4 + 4), [x0, y0, z0] = w.lmBead.slice(j * 4, j * 4 + 3);
      if (x === x0 && y === y0 && z0 - z > 0.003 && z > 0.02) wide.push(r / (0.0065 * u.lmLetA[0] / 0.5)); // it falls; in a drop's own size, 0.7 to 1.3
    }
  } });
  const full = wide.filter(function (r) { return r > 0.65; }).length / wide.length;
  assert.ok(wide.length > 60 && full > 0.6, (full * 100).toFixed(0) + '% of ' + wide.length + ' are of their full size: ' + wide.filter(function (_, i) { return i % 7 === 0; }).map(function (r) { return r.toFixed(2); }));
});

/** Things in the air on frame `a` with nothing near them, two thirds as wide at least, on frame `b`: those as wide as can be
 *  seen (a pool unit is about 1000 pixels). */
function missing(a: Snap, b: Snap): string[] {
  const out: string[] = [];
  for (let i = 0; i < a.lmBeads[0]; i++) {
    const [x, y, z, r] = a.lmBead.slice(i * 4, i * 4 + 4);
    if (z - r < 0.036) continue; // its lower edge meets the metal within the frame: the fastest (the storm's biggest splash) falls 2.1 a second
    if (r < 0.0016 || (a.lmFall[10] < 0.3 && Math.hypot(x - a.lmFall[8], y - a.lmFall[9]) < 0.05)) continue; // (a kick throws its beads out of the metal as it hits)
    let near = false;
    for (let j = 0; j < b.lmBeads[0] && !near; j++) near = Math.hypot(b.lmBead[j * 4] - x, b.lmBead[j * 4 + 1] - y, b.lmBead[j * 4 + 2] - z) < 0.045 && b.lmBead[j * 4 + 3] > 0.65 * r - 0.0012;
    if (!near) out.push('a bead ' + (r * 2000).toFixed(0) + ' pixels wide at height ' + z.toFixed(3));
  }
  for (let k = 0; k * 4 < a.lmFall.length; k++) {
    const [x, y, age, w] = a.lmFall.slice(k * 4, k * 4 + 4);
    // a splash begins with nothing (its pit opens, its column rises); from 2.75 on nothing of a drop is left
    if (w < 0.0016 || age >= 2.75 || (k > 1 && age < 0.3)) continue;
    if (age < 0) {
      const on = onScreen(a, x, y, 0.6 * w - 0.28 * age);
      if (on[0] < -0.03 || on[0] > 1.03 || on[1] < -0.03 || on[1] > 1.03) continue; // still over the picture
    }
    let near = false;
    for (let j = 0; j * 4 < b.lmFall.length && !near; j++) {
      const n = b.lmFall.slice(j * 4, j * 4 + 4);
      near = Math.hypot(n[0] - x, n[1] - y) < 0.02 && Math.abs(n[2] - age) < 0.6 && n[3] > 0.65 * w - 0.0012;
    }
    if (!near) out.push('drop ' + k + ' of age ' + age.toFixed(2) + ', ' + (w * 2000).toFixed(0) + ' pixels wide');
  }
  return out;
}
test('limits: no bead, drop or spray comes or goes in one frame, in any chapter, at any tempo, wherever a chapter is left', function () {
  const runs: Array<[string, Part[], Play]> = [];
  [120, 150, 174].forEach(function (bpm) {
    runs.push([bpm + ' BPM', [['intro', 20], ['groove', 40], ['breakdown', 44], ['build', 8]], { bpm }]);
    runs.push([bpm + ' BPM', [['drop', 16], ['peak', 72], ['outro', 40]], { bpm }]);
  });
  // left in the middle of the storm's second strike, for each chapter; and quiet chapters after each other, off the bar
  ALL.forEach(function (to) { if (to !== 'drop' && to !== 'peak') runs.push(['the storm left while it strikes', [['drop', 16], ['peak', 19.3], [to, 12]], { mic: true }]); });
  (['intro', 'breakdown', 'outro'] as Chapter[]).forEach(function (a) { (['intro', 'breakdown', 'outro'] as Chapter[]).forEach(function (b) {
    if (a !== b) [4.4, 6.2, 9.7, 13].forEach(function (n) { runs.push([a + ' left after ' + n + ' beats', [[a, n], [b, 14]], { from: 1.3 }]); });
  }); });
  // the most there can be in the air: a deck cued out of a drop, its spray still up, into quick kicks
  (['groove', 'peak'] as Chapter[]).forEach(function (to) { [3.5, 4.5].forEach(function (n) { [0, 0.5].forEach(function (from) {
    runs.push(['the drop left after ' + n + ' beats for quick kicks', [['drop', n], [to, 8]], { bpm: 120, from, kicks: [0, 0.25, 0.5, 1, 1.25, 1.5, 2, 2.25, 2.5, 3, 3.25, 3.5] }]);
  }); }); });
  const room = liquidMetal().uniforms.lmBead.value.length;
  let seen = 0;
  runs.forEach(function ([name, parts, o]) {
    let was: Snap | null = null;
    play(parts, Object.assign({}, o, { each: function (u: Snap, f: Frame) {
      assert.ok(u.lmPushes[0] < 16 && u.lmBeads[0] < room, name + ': the lists fill: ' + u.lmBeads[0] + ' beads, ' + u.lmPushes[0] + ' pushes at beat ' + f.beats.toFixed(2));
      if (was && !(f.story.entered && f.story.chapter === 'drop')) {
        seen += was.lmBeads[0];
        const label = name + ', ' + f.story.chapter + ' at beat ' + f.story.beatsIn.toFixed(2) + ': ';
        assert.deepEqual(missing(was, u).map(function (s) { return label + s + ' is gone in one frame'; }), []);
        assert.deepEqual(missing(u, was).map(function (s) { return label + s + ' is there in one frame'; }), []);
      }
      was = u;
    } }));
  });
  assert.ok(seen > 5000, 'beads seen: ' + seen);
});

/** Kicks as close together as the detector says them (measured on the real engine: 0.117 s at the closest, broken beats and
 *  triplets at 0.13 to 0.25 s, up to five within a splash's life) and as fast as a deck plays them. */
const KICKED: Array<[string, number[], number[]]> = [
  ['on every beat', [0, 1, 2, 3], [120, 150, 174, 178, 181, 185]], ['a beat, its half and the next', [0, 0.5, 1, 2, 2.5, 3], [120, 128, 140, 150]],
  ['on every half beat', [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], [120, 128, 140, 150, 174]], ['a quarter before the beat', [0, 0.75, 1, 1.75, 2, 2.75, 3, 3.75], [120, 128]],
  ['triplets in the last two beats', [0, 1, 2, 2 + 1 / 3, 2 + 2 / 3, 3, 3 + 1 / 3, 3 + 2 / 3], [120, 128, 150]], ['on every quarter beat', [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75], [120, 128]],
];
test('limits: every kick of a groove and of the storm has its splash, however close the kicks are, and none goes in one frame for it', function () {
  KICKED.forEach(function ([name, kicks, tempos]) { tempos.forEach(function (bpm) { (['groove', 'peak'] as Chapter[]).forEach(function (c) {
    const label = c + ' at ' + bpm + ' BPM, kicks ' + name + ': ';
    let heard = 0, splashes = 0, was: Snap | null = null;
    const close = Math.min.apply(null, kicks.map(function (k, i) { return (i + 1 < kicks.length ? kicks[i + 1] : 4 + kicks[0]) - k; })) * 60 / bpm;
    const full: { [spot: string]: number } = {}; // each splash's size as it began
    play([[c, 68]], { bpm, kicks, each: function (u, f) {
      if (f.audio.onKick) { heard++; if (u.lmFall[10] < 0.1 && u.lmFall[11] > 0.01) splashes++; }
      for (let i = 8; i < u.lmFall.length; i += 4) {
        const [x, y, age, w] = u.lmFall.slice(i, i + 4), spot = x + ',' + y;
        if (!(spot in full) && age < 0.2) full[spot] = w;
        if (close > 0.22 && age < 2.75 && spot in full) assert.equal(w, full[spot], label + 'a splash is taken back at age ' + age.toFixed(2) + ' with kicks ' + close.toFixed(3) + ' s apart');
      }
      assert.ok(u.lmPushes[0] < 16, label + 'the pushes fill');
      u.lmFall.forEach(function (w, i) { if (i % 4 === 3 && w > 0 && u.lmFall[i - 1] < 3) assert.ok(i < 4 * u.lmFalls[0], label + 'the shader stops before a splash of age ' + u.lmFall[i - 1].toFixed(2) + ' at beat ' + f.beats.toFixed(2)); });
      if (was) {
        assert.deepEqual(missing(was, u).map(function (x) { return label + x + ' is gone in one frame at beat ' + f.beats.toFixed(2); }), []);
        assert.deepEqual(missing(u, was).map(function (x) { return label + x + ' is there in one frame at beat ' + f.beats.toFixed(2); }), []);
      }
      was = u;
    } });
    assert.ok(heard >= 17 * kicks.length - 1 && splashes === heard, label + splashes + ' splashes of ' + heard + ' kicks');
  }); }); });
});

test('limits: every loop of the shader over the drops goes to the last there is, and stops at lmFalls', function () {
  const src = passSource('B') + passSource('C'), n = liquidMetal().uniforms.lmFall.value.length;
  const loops = src.match(/for\(int i = 0; i < \d+; i\+\+\)\{\s*(if\(i >= lmFalls\) break;\s*)?vec4 f = lmFall\[i\];/g) || [];
  loops.forEach(function (x) { assert.ok(/i < 2;/.test(x) || (x.indexOf('i < ' + n + ';') > 0 && x.indexOf('lmFalls') > 0), x); }); // (two fall by themselves)
  assert.equal(loops.length, (src.match(/lmFall\[i\]/g) || []).length, 'lmFall is read in these loops only');
  assert.equal((src.match(/if\(lmCrown\.y > \.004 \|\| lmFalls > 0\)/g) || []).length, 1, 'what stands on the pool has its own slopes, whichever drop it is');
});

test('limits: the light bars only dim while the great drop falls, however short the build', function () {
  [2, 4, 8, 32].forEach(function (len) {
    let last = Infinity;
    for (let left = Math.min(1.5, len); left >= 0; left -= 0.02) {
      const bars = poseOf(Object.assign({}, STORY_AT_REST, { chapter: 'build', p: 1 - left / len, beatsIn: len - left, toDrop: left }), 0).pose.bars;
      assert.ok(bars <= last + 1e-9, 'a build of ' + len + ' beats: the bars rise to ' + bars.toFixed(3) + ' with ' + left.toFixed(2) + ' beats left');
      last = bars;
    }
    const before = poseOf(Object.assign({}, STORY_AT_REST, { chapter: 'build', p: Math.max(0, 1 - 1.51 / len), beatsIn: Math.max(0, len - 1.51), toDrop: 1.51 }), 0).pose.bars;
    const after = poseOf(Object.assign({}, STORY_AT_REST, { chapter: 'build', p: 1 - 1.49 / len, beatsIn: len - 1.49, toDrop: 1.49 }), 0).pose.bars;
    assert.ok(Math.abs(after - before) < 0.02, 'a build of ' + len + ' beats: the bars step from ' + before.toFixed(3) + ' to ' + after.toFixed(3) + ' as the drop lets go');
  });
});

test('limits: a drop still on its way when one quiet chapter follows another is its own size x the metal under it, never less and less', function () {
  let seen = 0;
  // the entrance sets off at each of these beats, the chapter turns while the metal reaches the drop's spot
  for (let s = 0; s < 4; s += 0.25) [3.6, 4.4, 5.2, 6].forEach(function (turn) {
    const change = function (beat: number): Change { return { own: true, moment: 'phrase', moveBeats: 8, arrive: Math.min(1, Math.max(0, beat - s) / 8) }; };
    const fr = new THREE.Vector4();
    let size = 0, at = '';
    play([['breakdown', turn], ['outro', 3]], { change, each: function (u, f) {
      const [x, y, age, w] = u.lmFall, spot = x.toFixed(3) + ',' + y.toFixed(3), sure = pourSureAt(fr.fromArray(u.lmFront), x, y);
      if (age > 2.8 || sure < 0.15 || w < 0.001) return;
      if (f.story.chapter !== 'outro') { at = spot; size = w / sure; return; } // its size as the chapter turns
      if (spot !== at) return;
      seen++;
      assert.ok(Math.abs(w / sure - size) < 0.03 * size, 'the entrance at beat ' + s + ', the turn at ' + turn + ': the drop goes from ' + size.toFixed(4) + ' to ' + (w / sure).toFixed(4) + ' (metal ' + sure.toFixed(2) + ' there) at age ' + age.toFixed(2));
    } });
  });
  assert.ok(seen > 200, 'frames seen: ' + seen);
});

// ---- Its own exit and entrance: the metal drains into the middle of the pool and pours back ----

test('moves: the drain at a breakdown and a phrase, the pour at a breakdown, a return, a phrase and on a drop', function () {
  const m = liquidMetal().moves;
  assert.deepEqual(m.exit, { break: { own: 8, under: 'fade' }, phrase: { own: 4, under: 'fade' } });
  assert.deepEqual(m.arrive, { drop: { own: 1, under: 'cut' }, break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } });
});

// Every way a frame says 'no own move of mine now': every uniform is exactly that of the show simply playing.
const RESTS: Array<[string, Change]> = [
  ['the set\'s hand-over playing over it as it leaves (not own)', { exit: 0.5, moment: 'phrase', own: false, moveBeats: 4 }],
  ['the set\'s hand-over playing over it as it comes in (not own)', { arrive: 0.3, moment: 'drop', own: false, moveBeats: 1 }],
  ['its own drain at its first frame (exit 0)', { exit: 0, moment: 'break', own: true, moveBeats: 8 }],
  ['its own pour at its last frame (arrive 1)', { arrive: 1, moment: 'break', own: true, moveBeats: 12 }],
];
test('moves: at rest it draws exactly its usual picture, the pour skipped, in every chapter', function () {
  ALL.forEach(function (c) {
    const plain = play([[c, 4]], { from: 3.4 });
    RESTS.forEach(function ([name, change]) { assert.deepEqual(play([[c, 4]], { from: 3.4, change: function () { return change; } }), plain, c + ', ' + name); });
    plain.forEach(function (u) { assert.deepEqual(u.lmFront.slice(0, 2), [POUR_FULL, 0]); });
  });
});

const MOVES: Array<{ name: string; side: 'exit' | 'arrive'; moment: Moment; beats: number }> = [
  { name: 'the drain at a breakdown', side: 'exit', moment: 'break', beats: 8 },
  { name: 'the drain at a phrase', side: 'exit', moment: 'phrase', beats: 4 },
  { name: 'the pour at a breakdown', side: 'arrive', moment: 'break', beats: 8 },
  { name: 'the pour at a return', side: 'arrive', moment: 'return', beats: 3 },
  { name: 'the pour at a phrase', side: 'arrive', moment: 'phrase', beats: 6 },
  { name: 'the flood on a drop', side: 'arrive', moment: 'drop', beats: 1 },
];
/** What is the same frame for frame once a move is over. (A splash, a bead or a push decided while it played keeps
 *  what was decided then: a kick on the bare floor throws nothing later.) */
const AT_HOME = ['lmCam', 'lmCamB', 'lmSea', 'lmSpike', 'lmLetA', 'lmLetB', 'lmCrown', 'lmRing', 'lmGiant', 'lmLight', 'lmBolt', 'lmOut', 'lmTune', 'lmPost',
  'lmFlow', 'lmSpin', 'lmLift', 'lmSweep', 'lmFront'];
function smooth01(x: number): number { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); }
/** How much metal the shader draws at a spot `s` out (a share of what the camera sees), for the front [x, y]. */
function wetAt(front: number[], s: number): number { return front[0] >= 2 ? 1 : smooth01((front[0] - s) / front[1]); }

ALL.forEach(function (c) {
  test('moves whole and called off, in the chapter ' + c + ': no spot bare or full in one frame, nothing flies over the bare floor, home again after', function () {
    MOVES.forEach(function (m) {
      [120, 174].forEach(function (bpm) {
        [1, 0.5].forEach(function (peak) { // 1: the whole move; 0.5: called off half way, run back at the page's speed
          const label = c + ', ' + m.name + (peak < 1 ? ' called off' : '') + ' at ' + bpm + ' BPM';
          const turn = peak * m.beats, back = Math.max(1, turn / 4), over = peak < 1 ? turn + turn / back : m.beats;
          const change = function (beat: number): Change {
            if (beat >= over) return {};
            const v = beat < turn ? beat / m.beats : Math.max(0, turn - (beat - turn) * back) / m.beats;
            return Object.assign({ own: true, moment: m.moment, moveBeats: m.beats }, m.side === 'exit' ? { exit: v } : { arrive: v });
          };
          const len = Math.ceil(over) + 1, moved = play([[c, len]], { bpm, change, from: 1.3 }), plain = play([[c, len]], { bpm, from: 1.3 });
          const fr = new THREE.Vector4();
          let worst = 0;
          moved.forEach(function (u, i) {
            const beat = i / 60 * bpm / 60, seen = u.lmFront[0] < 2 || (i > 0 && moved[i - 1].lmFront[0] < 2);
            assert.deepEqual(finite(u), [], label);
            // a show that has left, and an entrance called off, are not drawn again until they come in anew
            const seam = beat >= over && (m.side === 'arrive') === (peak < 1);
            if (i > 0 && seen && !seam) for (let s = 0; s <= 1; s += 0.02) worst = Math.max(worst, Math.abs(wetAt(u.lmFront, s) - wetAt(moved[i - 1].lmFront, s)));
            if (beat >= over) AT_HOME.forEach(function (k) { assert.deepEqual(u[k], plain[i][k], label + ': ' + k + ' at home, beat ' + beat.toFixed(2)); });
            // across the first and the last frame of a move nothing seen jumps (a drop's flood hits at once)
            if (i > 0 && !seam && !(c === 'drop' && i === 1) && m.moment !== 'drop') Object.keys(STEP).forEach(function (k) {
              u[k].forEach(function (v, n) { if (k !== 'lmOut' || n !== 3) assert.ok(Math.abs(v - moved[i - 1][k][n]) <= STEP[k], label + ': ' + k + '[' + n + '] jumps at beat ' + beat.toFixed(2)); });
            });
            fr.fromArray(u.lmFront);
            for (let j = 0; j < u.lmBeads[0]; j++) assert.ok(pourSureAt(fr, u.lmBead[j * 4], u.lmBead[j * 4 + 1]) > 0, label + ': a bead over the bare floor');
          });
          assert.ok(worst <= (m.moment === 'drop' ? 0.5 : 0.34), label + ': a spot changes by ' + worst.toFixed(2) + ' in one frame');
        });
      });
    });
  });
});

test('moves\' ends: an exit leaves no metal and an entrance begins with none; at an entrance\'s end it covers all the camera sees', function () {
  MOVES.forEach(function (m) {
    const own = { own: true, moment: m.moment, moveBeats: m.beats };
    const start = pourFront(Object.assign({}, AT_REST, own, m.side === 'exit' ? { exit: 1 } : { arrive: 0 }));
    const near = pourFront(Object.assign({}, AT_REST, own, m.side === 'exit' ? { exit: 1e-6 } : { arrive: 1 - 1e-6 }));
    for (let s = 0; s <= 1; s += 0.01) {
      assert.equal(wetAt(start, s), 0, m.name + ': metal at ' + s.toFixed(2) + ' with the pool empty');
      assert.ok(wetAt(near, s) > 0.999, m.name + ': bare at ' + s.toFixed(2) + ' with the pool full');
    }
    assert.ok(pourEdge(m.beats) > 0 && pourEdge(m.beats) <= 0.5);
  });
  // with the metal all gone nothing of it stands: no crown, no great drop, no falling drop, no bead
  ALL.forEach(function (c) {
    play([[c, 12]], { change: function () { return { exit: 1, own: true, moment: 'break', moveBeats: 8 }; }, each: function (u) {
      assert.deepEqual([u.lmBeads[0], u.lmCrown[1], u.lmRing[1], u.lmGiant[3]].concat(u.lmFall.filter(function (_, i) { return i % 4 === 3 && i > 0; })).filter(function (v) { return v !== 0; }), [], c);
    } });
  });
});

test('moves: coming in after another show, the first drop falls while the floor is still bare, and the metal spreads from where it lands', function () {
  // the page gives the hand-over four beats, then plays the entrance
  const change = function (beat: number): Change { return beat >= 12 ? {} : { own: true, moment: 'phrase', moveBeats: 8, arrive: Math.max(0, beat - 4) / 8 }; };
  let falling = 0, landed = -1;
  play([['intro', 16]], { mic: true, change, each: function (u, f) {
    if (f.beats < 4 && u.lmFall[3] > 0 && u.lmFall[2] < 0) falling++;
    if (landed < 0 && u.lmFront[0] > 0) landed = f.beats;
  } });
  assert.ok(falling > 60, 'the drop is seen falling for ' + falling + ' frames before the entrance');
  assert.ok(Math.abs(landed - 4) < 0.1, 'the metal comes as it lands: beat ' + landed);
});

test('moves: every part of the metal is behind the front, and the front\'s terms are skipped at rest', function () {
  const c = passSource('C'), a = passSource('A'), b = passSource('B');
  assert.ok(POUR_FULL >= 2);
  assert.ok(/float sure = 1\.;\s*if\(lmFront\.x < 2\.\) sure = pourWet\(q, SWELL_MAX\);/.test(a), 'Buffer A gates its pushes');
  const body = a.slice(a.lastIndexOf('void mainImage'));
  assert.equal((body.match(/h -= /g) || []).length, (body.match(/h -= sure\*/g) || []).length, 'every push is x the metal surely there');
  assert.ok(/if\(lmFront\.x < 2\.\) h = mix\(-\.03, h, pow\(pourWet\(q, h0\), \.45\)\);\s*return h;/.test(b), 'the height ends in the front');
  assert.ok(/if\(lmFront\.x < 2\.\) col = mix\(bareFloor\(rd\), col, wet\);/.test(c), 'the floor');
  assert.ok(/if\(lmFront\.x < 2\.\) c = mix\(bareFloor\(r\), c, pourWet\(q, b\.z\)\);/.test(c), 'the letters\' mirror of the pool');
});

// The front is a share of what the camera sees: seenReach must be the farthest spot from the letters' midline over
// the whole screen, for any camera the scene can set, at any aspect.
test('moves: the front spans what the camera sees: seenReach is the farthest seen spot, over every pixel, any camera, from a line or a spot', function () {
  {
    let st = 3;
    const R = function (): number { st = (st * 16807) % 2147483647; return st / 2147483647; };
    for (let n = 0; n < 300; n++) {
      const cam = new THREE.Vector4(R() * 1.5, (R() * 2 - 1) * 1.6, 0.5 + R() * 1.3, R() * 0.4 - 0.35);
      const camB = new THREE.Vector3(R() * 0.2 - 0.1, R() * 0.13, (R() * 2 - 1) * 0.05);
      const aspect = [16 / 9, 4 / 3, 21 / 9, 1][n % 4], cap = [0.42, 0, 0.2][n % 3];
      // the shader's camera, built as mainImage builds it
      const cp = Math.cos(cam.x), sp = Math.sin(cam.x), cy = Math.cos(cam.y), sy = Math.sin(cam.y), cr = Math.cos(camB.z), sr = Math.sin(camB.z);
      const yaw = function (v: number[]): number[] { return [cy * v[0] - sy * v[1], sy * v[0] + cy * v[1], v[2]]; };
      const fw = yaw([0, sp, -cp]), up = yaw([0, cp, sp]), rt = yaw([1, 0, 0]), ro = yaw([0, -cam.z * sp, cam.z * cp]);
      ro[0] += camB.x; ro[1] += cam.w; ro[2] += camB.y;
      let most = 0;
      for (let i = 0; i <= 40; i++) for (let j = 0; j <= 24; j++) {
        const x0 = (i / 40 - 0.5) * aspect, y0 = j / 24 - 0.5, px = cr * x0 - sr * y0, py = sr * x0 + cr * y0;
        const d = [0, 1, 2].map(function (k) { return (rt[k] * px + up[k] * py) * 0.6 + fw[k]; });
        let field = 4;
        if (d[2] < -1e-3) {
          const tp = ro[2] / -d[2];
          field = Math.min(4, Math.hypot(Math.max(Math.abs(ro[0] + d[0] * tp) - cap, 0), ro[1] + d[1] * tp));
        }
        most = Math.max(most, field);
      }
      const reach = seenReach(cam, camB, aspect, cap);
      assert.ok(Math.abs(most - reach) < 1e-6, 'camera ' + n + ': the screen sees ' + most + ', seenReach says ' + reach);
    }
  }
});

test('moves and story: every scene uniform the passes declare is one the scene sets, and each is read', function () {
  const s = liquidMetal(), src = ['A', 'B', 'C', 'image'].map(passSource).join('\n');
  const names = Array.from(new Set((src.match(/uniform \w+ lm\w+/g) || []).map(function (m) { return m.split(' ')[2]; }))).sort();
  assert.deepEqual(names, Object.keys(s.uniforms).sort());
  names.forEach(function (n) { assert.ok((src.match(new RegExp('\\b' + n + '\\b', 'g')) || []).length > 4, n + ' is declared in the four passes and read in none'); });
});

// ---- the horses (liquid-metal-horses.ts) ----

type Herded = ReturnType<typeof liquidMetal>;
test('horses: a herd rides in on the great wave where no strike is, single ones rear up beside the letters, on whole beats of the storm only', function () {
  ([[false, 1], [true, 1], [false, 2]] as Array<[boolean, number]>).forEach(function ([mic, round]) {
    const s = liquidMetal(), first: Array<[number, number]> = [], was = s.herd.horses.map(function (): boolean { return false; });
    const parts: Part[] = round === 1 ? [['drop', 16], ['peak', 80], ['outro', 24]] : [['drop', 16], ['peak', 16], ['breakdown', 16], ['drop', 16], ['peak', 48], ['outro', 24]];
    play(parts, { mic, scene: s, each: function (u, f) {
      const c = f.story.chapter, out = s.herd.horses.map(function (h) { return outOf(h) > 0; });
      out.forEach(function (o, i) { if (o && !was[i]) { first.push([f.story.drops * 1000 + Math.floor(f.audio.beatIndex), i]); assert.equal(c, 'peak', 'one breaks out in the ' + c); } was[i] = o; });
      if (c !== 'peak' && f.story.beatsIn > 2) assert.ok(!out.some(Boolean), 'one is still there ' + f.story.beatsIn.toFixed(1) + ' beats into the ' + c);
      assert.equal(u.lmHerds[0], out.filter(Boolean).length);
    } });
    const herds: { [beat: number]: number } = {};
    first.forEach(function ([b]) { herds[b] = (herds[b] || 0) + 1; });
    const most = Math.max.apply(null, Object.keys(herds).map(function (b) { return herds[+b]; }));
    assert.equal(most, round === 1 ? 3 : 5, 'the herd: ' + JSON.stringify(herds));
    assert.ok(Object.keys(herds).length >= 6, 'they come again and again: ' + JSON.stringify(herds));
  });
});
test('horses: none jumps from one frame to the next, at any tempo, when the storm is left and when a deck rolls', function () {
  const at = function (s: Herded, i: number): number[] { const h = s.herd.horses[i], p = { x: 0, y: 0 }; s.herd.spot(i, p); return [p.x, p.y, outOf(h) * h.size]; };
  [120, 132, 174].forEach(function (bpm) { [17.6, 18.4, 20, 24.8, 27.2].forEach(function (left) {
    const s = liquidMetal();
    let was: number[][] | null = null;
    play([['drop', 16], ['peak', left], ['breakdown', 8]], { bpm, scene: s, each: function (_, f) {
      const now = s.herd.horses.map(function (_h, i) { return at(s, i); });
      if (was) now.forEach(function (n, i) {
        const w = was![i];
        if (n[2] > 0 && w[2] > 0) assert.ok(Math.hypot(n[0] - w[0], n[1] - w[1]) < 0.03, 'horse ' + i + ' jumps aside at beat ' + f.beats.toFixed(2));
        assert.ok(Math.abs(n[2] - w[2]) < 0.09, bpm + ' BPM, left after ' + left + ': horse ' + i + ' jumps up or down by ' + (n[2] - w[2]).toFixed(3) + ' at beat ' + f.beats.toFixed(2));
      });
      was = now;
    } });
  }); });
});
/** Where a horse's middle stands on a screen of 1920x1080, in pixels, and how large it is there. */
function horseOnScreen(s: ReturnType<typeof liquidMetal>, u: Snap, i: number): number[] {
  const h = s.herd.horses[i], p = { x: 0, y: 0 }, cp = Math.cos(u.lmCam[0]), sp = Math.sin(u.lmCam[0]), cy = Math.cos(u.lmCam[1]), sy = Math.sin(u.lmCam[1]);
  s.herd.spot(i, p);
  const x = p.x - sy * u.lmCam[2] * sp - u.lmCamB[0], y = p.y + cy * u.lmCam[2] * sp - u.lmCam[3], z = h.base + h.size * (-0.85 + (0.95 - h.low) * outOf(h)) - u.lmCam[2] * cp - u.lmCamB[1];
  const across = x * cy + y * sy, into = y * cy - x * sy, far = into * sp - z * cp, up = into * cp + z * sp;
  return [across / far / 0.6 * 1080, up / far / 0.6 * 1080, h.size / far / 0.6 * 1080];
}
test('horses: played by a deck, on and through one hot cue, none jumps in the picture or is gone in one frame; and the letters go down only as the great wave goes over them', function () {
  // the deck model's track: its drop on beat 160, the storm from 176. A cue from inside the storm, at every moment of a herd's and of
  // the single ones' time, back onto the storm's first beat, onto the drop's, and from one breakdown into the other
  const runs: Array<[number, number, number]> = [[150, 130, NaN]];
  // (a herd is out from 177 to 182, single ones from 184, 187 and 200)
  for (let b = 177.75; b < 191; b += 0.75) runs.push([170, b, 176], [170, b, 160]);
  for (let b = 201; b < 205; b += 1) runs.push([196, b, 176], [196, b, 160]);
  let worst = 0, seen = 0, where = '', dips = 0;
  runs.forEach(function ([from, cue, to]) {
    const r = new Rig({}, ['Liquid Metal']), s = liquidMetal(), c = new Cdj(1);
    (r.director.cur.scene as unknown as { story: { drop: 'own' } }).story = s.story;
    c.load(BASE, 0.05, ms(from), true); c.onAir = c.master = true; r.cdjs.push(c);
    let was: Array<number[] | null> | null = null, jump = to === to, chapter = '', low = false;
    r.each = function () {
      if (!r.lead) return;
      const f = r.director.cur.frame as Frame, at = (c.ms - BASE.beats[0].ms) / BEAT;
      onFrame(s)(f, s);
      const u = snapshot(s), now = s.herd.horses.map(function (h, i) { return outOf(h) > 0 ? horseOnScreen(s, u, i).concat(outOf(h)) : null; });
      const down = f.story.chapter === 'peak' && chapter === 'peak' && thereNow(u) < 0.5;
      if (down && !low) { dips++; assert.ok(u.lmWave[1] > 0.2 && Math.abs(u.lmWave[0]) < 0.6, 'cue ' + cue + ' to ' + to + ', beat ' + at.toFixed(2) + ': the letters go down, and the wave is ' + u.lmWave[1].toFixed(2) + ' high and ' + u.lmWave[0].toFixed(2) + ' off'); }
      low = down;
      const cut = f.story.chapter === 'drop' && chapter !== 'drop'; // the drop's own bang: the camera cuts to it, the horses go on
      const label = 'cue ' + cue + ' to ' + to + ', ' + f.story.chapter + ' at ' + at.toFixed(2) + ': horse ';
      if (was) was.forEach(function (w, i) {
        const n = now[i];
        if (!w || w[3] < 0.1) return;
        assert.ok(n && Math.abs(n[3] - w[3]) < 0.2, label + i + ' was ' + w[3].toFixed(2) + ' out of the metal and is ' + (n ? n[3].toFixed(2) : 'gone'));
        seen++;
        const step = Math.hypot(n[0] - w[0], n[1] - w[1]);
        if (!cut && step > worst) { worst = step; where = label + i; }
      });
      was = now; chapter = f.story.chapter;
      if (jump && at >= cue) { c.ms = ms(to); jump = false; }
    };
    r.run((to === to ? cue - from + 8 : 130) * BEAT / 1000);
  });
  assert.ok(seen > 3000, 'horses seen: ' + seen);
  assert.ok(dips > 0, 'the letters never went down');
  assert.ok(worst < 45, 'the most one moves in a frame: ' + worst.toFixed(0) + ' pixels, ' + where);
});
test('horses: whichever look the storm begins with, a herd rides in on every second phrase of it, in a look that shows them whole, and every look comes', function () {
  [0, 16, 32, 48].forEach(function (from) { [false, true].forEach(function (mic) {
    const s = liquidMetal(), was = s.herd.horses.map(function (): boolean { return false; }), herds: { [phrase: number]: number } = {}, pitch: { [phrase: number]: number } = {};
    let lowest = 9;
    play([['drop', 16], ['peak', 128]], { from, mic, scene: s, each: function (u, f) {
      const phrase = Math.floor(f.story.beatsIn / 16);
      if (f.story.chapter !== 'peak') return;
      const inn = f.story.beatsIn % 16;
      if (inn > 8.5 && inn < 10) pitch[phrase] = u.lmCam[0]; // (the look has arrived)
      if (inn > 1.5 && inn < 5 && s.herd.uniforms.lmHerds.value >= 2) lowest = Math.min(lowest, u.lmCam[0]);
      s.herd.horses.forEach(function (h, i) { const o = outOf(h) > 0; if (o && !was[i] && f.story.beatsIn % 16 < 4) herds[phrase] = (herds[phrase] || 0) + 1; was[i] = o; });
    } });
    const label = 'from variant ' + from / 16 + (mic ? ', microphone' : '') + ': ', at = Object.keys(herds).map(Number);
    assert.ok(at.length === 4 && at.every(function (p, i) { return herds[p] === 3 && (i === 0 || p - at[i - 1] === 2); }), label + 'herds ' + JSON.stringify(herds));
    assert.ok(lowest > 1.15, label + 'the camera is still up at ' + lowest.toFixed(2) + ' as a herd rides');
    at.forEach(function (p) { assert.ok(pitch[p] > 1.2, label + 'phrase ' + p + ' is seen from above: ' + pitch[p].toFixed(2)); });
    assert.equal(Object.values(pitch).filter(function (p) { return p < 1.1; }).length, 2, label + 'the look from above: ' + JSON.stringify(pitch));
  }); });
});
test('horses: on real decks a loop held over the beat they come on brings them once, not at every turn', function () {
  // the deck model's track: its drop on beat 160, the storm from 176; a herd on 177, single ones on 184 and 187
  ([[176.5, 1], [183.5, 1], [176.75, 0.5]] as Array<[number, number]>).forEach(function ([from, long]) {
    const r = new Rig({}, ['Liquid Metal']), s = liquidMetal(), c = new Cdj(1), was = s.herd.horses.map(function (): boolean { return false; });
    (r.director.cur.scene as unknown as { story: { drop: 'own' } }).story = s.story;
    c.load(BASE, 0.05, ms(from - 6), true);
    c.onAir = c.master = true;
    c.loop = [ms(from), ms(from + long)];
    r.cdjs.push(c);
    let out = 0, beats = 0;
    r.each = function () {
      if (!r.lead) return;
      const f = r.director.cur.frame as Frame;
      onFrame(s)(f, s);
      beats += f.dt * f.audio.bpm / 60;
      s.herd.horses.forEach(function (h, i) { const o = outOf(h) > 0; if (o && !was[i]) out++; was[i] = o; });
    };
    r.run(26 * BEAT / 1000);
    const herd = from < 180, most = herd ? 3 * (1 + Math.ceil(20 / 7.5)) : 1 + Math.ceil(20 / 2.5);
    assert.ok(beats > 15 && out >= 1 && out <= most, 'beat ' + from + ' to ' + (from + long) + ' held for ' + beats.toFixed(0) + ' beats: ' + out + ' came out');
  });
});
test('horses: none stands in the letters or before them, but the one that rears up where the wave has taken them down', function () {
  const s = liquidMetal(), p = { x: 0, y: 0 };
  let near = 9, alone = 0;
  play([['drop', 16], ['peak', 112]], { scene: s, each: function (u) {
    s.herd.horses.forEach(function (h, i) { if (outOf(h) > 0) { s.herd.spot(i, p); const c = Math.cos(u.lmCam[1]), n = Math.sin(u.lmCam[1]); const d = p.y * c - p.x * n; if (thereNow(u) > 0.3) near = Math.min(near, h.age > 3.4 ? 9 : d); else if (d < 0.3) alone++; } });
  } });
  assert.ok(alone > 300, 'one stands in their place in ' + alone + ' frames');
  assert.ok(near > 0.12, 'the nearest is ' + near.toFixed(2) + ' behind the word, as the camera looks');
});
