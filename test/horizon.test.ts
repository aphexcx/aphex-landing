// Horizon never throws and never hands its shader a NaN or an Infinity, on any frame, whatever the frame: no
// audio at all, a bpm of 0, a dt of 0, a kick on every frame, any variant, travel past 4096 beats. And
// everything it moves on the beat follows the music's beat clock, not the scene's own count.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { horizon } from '../src/visualizer/scenes/horizon';
import { AT_REST, Frame, Scene } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';

function audio(over: Partial<AudioFrame>): AudioFrame {
  return Object.assign({
    time: 0, dt: 1 / 60, bpm: 126, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0,
    beat: 0, kick: 0, bass: 0.5, mid: 0.5, high: 0.5, level: 0.5, intensity: 0.8, dropFlash: 0, micState: 'live',
    hasSignal: true, locked: true, confidence: 1, breakdown: false, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false,
  } as AudioFrame, over);
}

const colors = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.2, 0.6, 1), c: new THREE.Color(0.1, 0, 0.4) };

function uniforms(s: Scene): Record<string, { value: unknown }> {
  return (s as unknown as { u: Record<string, { value: unknown }> }).u;
}

function finite(at: string, v: unknown): void {
  if (typeof v === 'number') assert.ok(Number.isFinite(v), at + ' is ' + v);
  else if (v instanceof THREE.Vector4) [v.x, v.y, v.z, v.w].forEach(function (x, k) { assert.ok(Number.isFinite(x), at + '[' + k + '] is ' + x); });
}

interface Row {
  name: string;
  /** The audio for frame i (null: none at all), and the frame's own fields. */
  audio: (i: number) => AudioFrame | null;
  frame?: (i: number) => Partial<Frame>;
}

const ROWS: Row[] = [
  { name: 'no audio frame at all', audio: () => null },
  { name: 'a bpm of 0 and a dt of 0', audio: () => audio({ bpm: 0, dt: 0 }), frame: () => ({ dt: 0 }) },
  { name: 'a kick and a drop on every frame', audio: () => audio({ onKick: true, kick: 1, onDrop: true, dropFlash: 1, intensity: 1.1 }) },
  { name: 'a negative beat index and position, late in the beat', audio: () => audio({ beatIndex: -37, beatPos: -36.01, beatPhase: 0.99 }) },
  { name: 'negative and huge variants', audio: () => audio({}), frame: (i) => ({ variant: i % 2 ? -7 : 1e9 }) },
  { name: 'travel and the beat past 4096', audio: (i) => audio({ beatPos: 4095 + i * 0.05 }), frame: (i) => ({ travel: 4095.9 + i * 0.01, beats: 1e5 + i }) },
  { name: 'a long dt stall', audio: () => audio({ dt: 0.5 }), frame: () => ({ dt: 0.5 }) },
];

for (const row of ROWS) {
  test('horizon: ' + row.name, function () {
    const s = horizon();
    s.resize(0, 0);
    s.resize(1, 1);
    s.enter();
    const u = uniforms(s);
    const before = Object.keys(u).map(function (k) { return u[k].value; });
    for (let i = 0; i < 600; i++) {
      const f: Frame = Object.assign({ audio: row.audio(i) as AudioFrame, t: i / 60, beats: i / 30, travel: i / 30, dt: 1 / 60, colors, variant: Math.floor(i / 60) }, row.frame ? row.frame(i) : {});
      s.update(f);
      if (i === 300) s.enter(); // re-entered mid-run, as the director does
      Object.keys(u).forEach(function (k) { finite(k + ' at frame ' + i, u[k].value); });
    }
    // the same uniform objects (vectors, textures) throughout: nothing made per frame
    Object.keys(u).forEach(function (k, i) { if (typeof before[i] === 'object') assert.equal(u[k].value, before[i], k + ' was replaced'); });
  });
}

// The beat clock: two visits that began at different points between two beats see different scene beat
// counts (Frame.beats) at the same moment of the music. Nothing may move by that: the shove, the rings,
// the bands, the sweeps all follow the live beat (audio.beatPhase, audio.beatPos).
test('horizon: the same live beat moves the same, whatever the scene\'s own beat count', function () {
  const one = horizon(), two = horizon();
  one.enter(); two.enter();
  (one as unknown as { seed: number }).seed = 0;
  (two as unknown as { seed: number }).seed = 0;
  const u1 = uniforms(one), u2 = uniforms(two);
  for (let i = 0; i < 400; i++) {
    const pos = 10 + i * 0.037;
    const a = audio({ beatPos: pos, beatPhase: pos - Math.floor(pos), beatIndex: Math.floor(pos), onKick: i % 13 === 0, kick: (i % 13) / 13 });
    const base = { audio: a, t: i / 60, travel: 3 + i * 0.03, dt: 1 / 60, colors, variant: 4 };
    one.update(Object.assign({ beats: pos - 10 }, base));          // this visit began on a beat
    two.update(Object.assign({ beats: pos - 10 + 0.4 }, base));    // this one 0.4 of a beat earlier
    Object.keys(u1).forEach(function (k) {
      if (k === 'uSeed' || k === 'uNoise') return;
      assert.deepEqual(u2[k].value, u1[k].value, k + ' differs at frame ' + i);
    });
  }
});

// ------------------------------------------------------------------ its own exit and entrance
// (transitions-interface.md v4). Its SUNSET (its exit at a breakdown): the sun goes down behind the monument, night
// falls, the stars come out and the letters light up from within; run backwards it is its SUNRISE (its entrance at
// a return or a phrase). On a drop, its ERUPTION: the monument bursts up out of the ground on the kick. Each is a
// pure function of Frame.exit / Frame.arrive: nothing of it is kept, so a change that runs back leaves the show as
// if it never moved, and the camera and the journey are never touched by it.

type Change = Pick<Frame, 'exit' | 'arrive' | 'moment' | 'own' | 'moveBeats'>;

/** The look a run is on (Frame.variant, with the seed at 0): 0 the sunset (dark letters against the sun), 2 the
 * eclipse (the letters lit from within). The moves are tried on both. */
let LOOK = 0;
const LOOKS_TRIED = [0, 2];

/** One frame of a run: the music at frame i (126 BPM unless bpm), the scene's own clock, the change fields. */
function moveFrame(i: number, change: Change, over: Partial<AudioFrame> = {}, dt = 1 / 60, bpm = 126): Frame {
  const pos = 40 + i * dt * bpm / 60;
  const a = audio(Object.assign({ bpm, dt, beatPos: pos, beatPhase: pos - Math.floor(pos), beatIndex: Math.floor(pos), onKick: i % 28 === 0, kick: (i % 28) / 28 }, over));
  return Object.assign({ audio: a, t: 3 + i * dt, beats: pos - 40, travel: 7 + i * dt * 2, dt, colors, variant: LOOK }, change) as Frame;
}

/** A Horizon on a known look (enter() picks its seed at random). */
function fresh(): Scene {
  const s = horizon();
  s.resize(1, 1);
  s.enter();
  (s as unknown as { seed: number }).seed = 0;
  uniforms(s).uSeed.value = 0;
  return s;
}

/** The uniforms that make the picture, copied (vectors as arrays). */
function snap(s: Scene): Record<string, unknown> {
  const u = uniforms(s), o: Record<string, unknown> = {};
  Object.keys(u).forEach(function (k) {
    if (k === 'uNoise') return;
    const v = u[k].value;
    o[k] = v instanceof THREE.Vector4 ? [v.x, v.y, v.z, v.w] : v;
  });
  return o;
}

function own(moment: Change['moment'], side: 'exit' | 'arrive', x: number, beats: number): Change {
  return side === 'exit'
    ? { exit: x, arrive: 1, moment, own: true, moveBeats: beats }
    : { exit: 0, arrive: x, moment, own: true, moveBeats: beats };
}

test('horizon: it declares its sunset at a breakdown, its eruption on a drop, its sunrise at a return or a phrase', function () {
  assert.deepEqual(horizon().moves, {
    exit: { break: { own: 12, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
  });
});

// At rest, wherever the page plays a hand-over that is not its own (exit or arrive running with own false), and at
// the very ends of its own moves (exit 0, arrive 1), the picture is exactly the usual one, frame for frame.
test('horizon: at rest, under a hand-over not its own, and at the ends of its own moves, the usual picture', function () {
  const ways: Array<{ name: string; change: (i: number) => Change }> = [
    { name: 'a hand-over not its own, leaving', change: (i) => ({ exit: (i % 100) / 100, arrive: 1, moment: 'phrase', own: false, moveBeats: 4 }) },
    { name: 'a hand-over not its own, coming in', change: (i) => ({ exit: 0, arrive: (i % 100) / 100, moment: 'break', own: false, moveBeats: 16 }) },
    { name: 'a drop not its own, coming in', change: (i) => ({ exit: 0, arrive: (i % 30) / 30, moment: 'drop', own: false, moveBeats: 1 }) },
    { name: 'its own sunset at its first frame', change: () => own('break', 'exit', 0, 12) },
    { name: 'its own sunrise at a return, at its last frame', change: () => own('return', 'arrive', 1, 3) },
    { name: 'its own sunrise at a phrase, at its last frame', change: () => own('phrase', 'arrive', 1, 6) },
    { name: 'its own eruption at its last frame', change: () => own('drop', 'arrive', 1, 1) },
  ];
  for (const look of LOOKS_TRIED) {
    LOOK = look;
    for (const w of ways) {
      const rest = fresh(), other = fresh();
      const L = (rest as unknown as { look: Record<string, number> }).look;
      for (let i = 0; i < 300; i++) {
        rest.update(moveFrame(i, AT_REST));
        other.update(moveFrame(i, w.change(i)));
        const r = snap(rest);
        // the usual picture: the look's own values, the monument in its place, no night
        assert.deepEqual([r.uLookA, r.uLookB, r.uLift], [[L.eclipse, L.terrain, L.lit, L.arc], [L.slats, L.beams, L.sun, 0], 0], 'look ' + look + ': at rest, not the usual picture at frame ' + i);
        assert.deepEqual(snap(other), r, 'look ' + look + ', ' + w.name + ': differs at frame ' + i);
      }
    }
  }
});

test('horizon: the sunset sets the sun and brings the night; the eruption raises the monument out of the ground', function () {
  LOOK = 0; // the letters dark against the sun: the night lights them
  const at = function (change: Change): Record<string, number[] | number> {
    const s = fresh();
    for (let i = 0; i < 120; i++) s.update(moveFrame(i, change));
    return snap(s) as Record<string, number[] | number>;
  };
  const rest = at(AT_REST);
  const half = at(own('break', 'exit', 0.5, 12));
  const done = at(own('break', 'exit', 1, 12));
  const restB = rest.uLookB as number[], halfB = half.uLookB as number[], doneB = done.uLookB as number[];
  assert.ok(halfB[2] < restB[2], 'the sun is lower half way through the sunset');
  assert.ok(doneB[2] < -0.15, 'at its end the sun is under the horizon (its radius is 0.15): ' + doneB[2]);
  assert.ok(halfB[3] > 0 && doneB[3] === 1 && restB[3] === 0, 'night falls: ' + restB[3] + ', ' + halfB[3] + ', ' + doneB[3]);
  assert.deepEqual([(rest.uLookA as number[])[2], (done.uLookA as number[])[2]], [0, 1], 'at night the letters are lit from within');
  // the camera and the journey are the usual ones: the sun goes, not the traveller
  assert.deepEqual([done.uCam, done.uZ], [rest.uCam, rest.uZ]);
  // the sunrise is the sunset backwards: arrive a is the sunset at 1 - a
  assert.deepEqual(at(own('phrase', 'arrive', 0.25, 6)), at(own('break', 'exit', 0.75, 12)));
  assert.deepEqual(at(own('return', 'arrive', 0, 3)), done);
  // the eruption: in the ground (its top is 20 over its centre at 16) at the kick, over its place for a moment,
  // home at the beat's end; it moves nothing else
  const kick = at(own('drop', 'arrive', 0, 1));
  assert.ok((kick.uLift as number) <= -36, 'the monument starts under the ground: ' + kick.uLift);
  assert.equal(at(own('drop', 'arrive', 1, 1)).uLift, 0);
  assert.ok((at(own('drop', 'arrive', 0.6, 1)).uLift as number) > 0, 'it rises past its place and settles');
  assert.equal(rest.uLift, 0);
  assert.deepEqual(Object.assign({}, kick, { uLift: 0 }), rest);
});

// A change called off runs back: exit 0 to 0.6 and back to 0 (a leaving show that stays), arrive 0 to 0.4 and back
// (an arriving show that is then not shown). From the frame it is back, the show is frame for frame the one that
// never moved; and at any frame of the run, the picture is that of its value, however it got there.
test('horizon: a move called off and run back leaves it exactly as if it never moved', function () {
  const runs: Array<{ name: string; side: 'exit' | 'arrive'; moment: Change['moment']; peak: number; beats: number }> = [
    { name: 'the sunset called off at 0.6', side: 'exit', moment: 'break', peak: 0.6, beats: 12 },
    { name: 'the sunrise called off at 0.4', side: 'arrive', moment: 'return', peak: 0.4, beats: 3 },
    { name: 'the eruption called off at 0.4', side: 'arrive', moment: 'drop', peak: 0.4, beats: 1 },
  ];
  for (const look of LOOKS_TRIED) for (const r of runs) {
    LOOK = look;
    // the value: 0 for 30 frames, out to the peak over 90, back over 60, then home
    const x = function (i: number): number {
      return i < 30 ? 0 : i < 120 ? (i - 30) / 90 * r.peak : i < 180 ? r.peak * (1 - (i - 120) / 60) : 0;
    };
    const change = function (i: number): Change {
      if (i >= 180) return AT_REST;
      return own(r.moment, r.side, x(i), r.beats);
    };
    const moved = fresh(), still = fresh();
    for (let i = 0; i < 400; i++) {
      moved.update(moveFrame(i, change(i)));
      // the twin that never moved: at rest when leaving; held at its start (arrive 0) when coming in
      still.update(moveFrame(i, i >= 180 || r.side === 'exit' ? AT_REST : own(r.moment, 'arrive', 0, r.beats)));
      if (i >= 180) assert.deepEqual(snap(moved), snap(still), 'look ' + look + ', ' + r.name + ': differs at frame ' + i + ' after it ran back');
    }
    // path independence: a twin given the run's value only from frame k on draws the same at frame k
    for (const k of [60, 100, 140, 170]) {
      const late = fresh(), run = fresh();
      for (let i = 0; i <= k; i++) {
        run.update(moveFrame(i, change(i)));
        late.update(moveFrame(i, i < k ? AT_REST : change(i)));
      }
      assert.deepEqual(snap(late), snap(run), 'look ' + look + ', ' + r.name + ': at frame ' + k + ' the picture depends on how it got there');
    }
  }
});

// A whole own move, at the tempos of a set, with frames of dt 0 and a stall: finite and in bounds every frame; the
// camera and the journey frame for frame those of a twin that never moved (what is drawn is the inner value); an
// entrance ends home, an exit holds its last picture.
test('horizon: a whole sunset, sunrise and eruption are finite and bounded at 120, 128, 140 and 174 BPM', function () {
  const moves: Array<{ side: 'exit' | 'arrive'; moment: Change['moment']; beats: number }> = [
    { side: 'exit', moment: 'break', beats: 12 },
    { side: 'arrive', moment: 'return', beats: 3 },
    { side: 'arrive', moment: 'phrase', beats: 6 },
    { side: 'arrive', moment: 'drop', beats: 1 },
  ];
  for (const look of LOOKS_TRIED) for (const bpm of [120, 128, 140, 174]) {
    LOOK = look;
    for (const m of moves) {
      const s = fresh(), twin = fresh();
      const u = uniforms(s), ut = uniforms(twin);
      let into = 0; // beats into the move
      for (let i = 0; i < 1200; i++) {
        const dt = i === 50 ? 0 : i === 51 ? 0.5 : i % 97 === 0 ? 0 : 1 / 60;
        into += dt * bpm / 60;
        const x = Math.min(1, into / m.beats);
        // once an entrance is done it plays at rest (and is the usual picture); an exit holds exit = 1
        const ch = x >= 1 && m.side === 'arrive' && i % 2 ? AT_REST : own(m.moment, m.side, x, m.beats);
        const drop = m.moment === 'drop' && i < 3 ? { onDrop: true, dropFlash: 1, onKick: true, kick: 1 } : {};
        s.update(moveFrame(i, ch, drop, dt, bpm));
        twin.update(moveFrame(i, AT_REST, drop, dt, bpm));
        const at = 'look ' + look + ' ' + bpm + ' BPM ' + m.moment + ' ' + m.side + ' frame ' + i;
        Object.keys(u).forEach(function (k) { finite(k + ' ' + at, u[k].value); });
        const la = u.uLookA.value as THREE.Vector4, lb = u.uLookB.value as THREE.Vector4;
        assert.ok(lb.z >= -0.2 && lb.z <= 0.2, 'sun elevation ' + lb.z + ' at ' + at);
        assert.ok(lb.w >= 0 && lb.w <= 1, 'night ' + lb.w + ' at ' + at);
        assert.ok(la.z >= 0 && la.z <= 1, 'lit ' + la.z + ' at ' + at);
        const lift = u.uLift.value as number;
        assert.ok(lift >= -40 && lift <= 2.2, 'lift ' + lift + ' at ' + at);
        assert.deepEqual([snap(s).uCam, u.uZ.value, u.uRingAge.value, u.uRingAmp.value], [snap(twin).uCam, ut.uZ.value, ut.uRingAge.value, ut.uRingAmp.value], 'the camera or the journey moved at ' + at);
        if (x >= 1 && m.side === 'arrive') assert.deepEqual(snap(s), snap(twin), 'not home at the end at ' + at);
      }
    }
  }
});

// ------------------------------------------------------------------ the sun's lights go down with the sun
// Gate r1 on PR 66 (M1, m2): in the Eclipse look the corona and the lensed ring stayed bright on the horizon through
// the night, and the streak slid down the road while the sun was half set. THE CLASS: every light Horizon draws that
// belongs to the sun is gone when the sun has set, and exactly as before while it plays. One factor does it, SUN_UP
// (how much of the sun is over the horizon: smoothstep(-SUN_R, 0, SUN_EL)); its reflections in the road go through the
// same sky() and monument(). The table: each light (its term in the shader carries SUN_UP) x each of the five looks x
// dusk 0, 0.5, 0.75, 1 (the factor read from the scene's own sun: 1 exactly at rest, 0 once the sun has set).

const SUN_LIGHTS: Array<{ light: string; term: RegExp }> = [
  { light: 'the disk', term: /col = mix\(col, sc, disk \* slat \* \(1\.0 - moon\) \* SUN_UP\);/ },
  { light: 'its glow (the afterglow over the horizon)', term: /col \+= mix\(nB, nA, 0\.35\) \* glow \* \(1\.0 - 0\.65 \* ecl\) \* SUN_UP;/ },
  { light: 'the clouds it lights from behind', term: /exp\(-sr \* 4\.0\) \* \(1\.0 - 0\.6 \* ecl\) \* SUN_UP\)/ },
  { light: 'the eclipse\'s corona, disc band and lensed ring', term: /\(corona \+ \(disc \* 0\.9 \+ lens \* 0\.75\) \* \(1\.0 - moon\)\) \* ecl \* SUN_UP \*/ },
  { light: 'the far ridges\' rim', term: /float edge = exp\(-\(ridge - el\) \* 260\.0\) \* SUN_UP;/ },
  { light: 'the shafts through the letters (its disk and the eclipse\'s ring)', term: /return s \* step\(lpH, q\.y\) \* SUN_UP;/ },
  { light: 'the monument\'s back light and halo', term: /float back = [^;]*\* SUN_UP;/ },
  { light: 'the slopes\' glints', term: /float spec = [^;]*\* SUN_UP;/ },
  { light: 'the motes it lights', term: /float fwd = [^;]*\* SUN_UP;/ },
  { light: 'the anamorphic streak', term: /float sv = \(1\.0 - uLookA\.x \* 0\.6\) \* SUN_UP;/ },
  { light: 'the streak\'s and the motes\' place: the sun on screen, never under the horizon', term: /vec3 sun = normalize\(vec3\(0\.0, max\(SUN_EL, 0\.0\), -1\.0\)\);/ },
];

function smoothstep(a: number, b: number, x: number): number { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

test('horizon: every light of the sun goes down with it (each light x each look x dusk 0, 0.5, 0.75, 1)', function () {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'visualizer', 'scenes', 'horizon.ts'), 'utf8');
  for (const l of SUN_LIGHTS) assert.ok(l.term.test(src), l.light + ': its term does not go down with the sun (SUN_UP)');
  assert.ok(/#define SUN_UP smoothstep\(-SUN_R, 0\.0, SUN_EL\)/.test(src) && /#define SUN_R 0\.15/.test(src), 'SUN_UP is how much of the sun is up');
  for (const look of [0, 2, 4, 6, 8]) {        // the five looks (Frame.variant, the seed at 0)
    for (const dusk of [0, 0.5, 0.75, 1]) {
      LOOK = look;
      for (const way of ['sunset', 'sunrise'] as const) {
        const s = fresh();
        const ch = dusk === 0 ? AT_REST : way === 'sunset' ? own('break', 'exit', dusk, 12) : own('phrase', 'arrive', 1 - dusk, 6);
        for (let i = 0; i < 60; i++) s.update(moveFrame(i, ch));
        const lb = uniforms(s).uLookB.value as THREE.Vector4;
        const up = smoothstep(-0.15, 0, lb.z);
        const at = 'look ' + look + ', ' + way + ' at dusk ' + dusk + ': the sun at ' + lb.z.toFixed(3) + ', its lights at ' + up;
        if (dusk === 0) assert.ok(up === 1 && lb.w === 0, at + ' (at rest they are exactly as before)');
        else if (dusk >= 0.75) assert.ok(up === 0 && lb.w > 0.75, at + ' (the sun has set: its lights are gone, the night nearly full)');
        else assert.ok(up > 0 && up < 1, at + ' (half way the sun is going down)');
      }
    }
  }
});
