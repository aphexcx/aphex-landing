// Horizon never throws and never hands its shader a NaN or an Infinity, on any frame, whatever the frame: no
// audio at all, a bpm of 0, a dt of 0, a kick on every frame, any variant, travel past 4096 beats. And
// everything it moves on the beat follows the music's beat clock, not the scene's own count. It tells the story of
// Frame.story: every chapter is a state that holds, any chapter follows any other, and it can leave from all of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { horizon } from '../src/visualizer/scenes/horizon';
import { AT_REST, Frame, Scene } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';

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

/** A moment of the story: `beats` into a chapter of `len` beats (its end known, as from the decks). */
function tell(chapter: Chapter, beats: number, len: number, drops: number, over: Partial<Story> = {}): Story {
  return Object.assign({
    chapter, p: len > 0 ? Math.min(1, Math.max(0, beats / len)) : 1, beatsIn: beats, beatsLeft: Math.max(0, len - beats),
    toDrop: chapter === 'build' ? Math.max(0, len - beats) : null, drops, vocal: 0, source: 'decks' as const, entered: beats === 0, from: null,
  }, over);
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
      const f: Frame = Object.assign({ audio: row.audio(i) as AudioFrame, t: i / 60, beats: i / 30, travel: i / 30, dt: 1 / 60, colors, variant: Math.floor(i / 60), story: STORY_AT_REST }, AT_REST, row.frame ? row.frame(i) : {});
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
  for (let i = 0; i < 406; i++) {
    const pos = 10 + i * 0.037;
    const a = audio({ beatPos: pos, beatPhase: pos - Math.floor(pos), beatIndex: Math.floor(pos), onKick: i % 13 === 0, kick: (i % 13) / 13 });
    const story = tell(CHAPTERS[Math.floor(i / 58)], (i % 58) * 0.037, 2.2, 1); // all seven chapters
    const base = Object.assign({ audio: a, t: i / 60, travel: 3 + i * 0.03, dt: 1 / 60, colors, variant: 4, story }, AT_REST);
    one.update(Object.assign({ beats: pos - 10 }, base));          // this visit began on a beat
    two.update(Object.assign({ beats: pos - 10 + 0.4 }, base));    // this one 0.4 of a beat earlier
    Object.keys(u1).forEach(function (k) {
      if (k === 'uSeed' || u1[k].value instanceof THREE.Texture) return;
      assert.deepEqual(u2[k].value, u1[k].value, k + ' differs at frame ' + i);
    });
  }
});

const SHADER = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'visualizer', 'scenes', 'horizon.ts'), 'utf8');

// ------------------------------------------------------------------ the story
type Change = Pick<Frame, 'exit' | 'arrive' | 'moment' | 'own' | 'moveBeats'>;
const BPM = 128, DB = BPM / 60 / 60; // beats a frame at 60 a second

/** A Horizon with a known seed (enter() picks one at random). */
function fresh(): Scene {
  const s = horizon();
  s.resize(1, 1);
  s.enter();
  (s as unknown as { seed: number }).seed = 0;
  uniforms(s).uSeed.value = 0;
  return s;
}
function pose(s: Scene): Record<string, number> { return Object.assign({}, (s as unknown as { pose: Record<string, number> }).pose); }

/** Frame i of a run: the music (a kick a beat), the scene's own clock, the story's moment, the change fields. */
function frame(i: number, story: Story, change: Change = AT_REST, variant = 0): Frame {
  const pos = 40 + i * DB, dt = 1 / 60;
  const a = audio({ bpm: BPM, dt, beatPos: pos, beatPhase: pos - Math.floor(pos), beatIndex: Math.floor(pos),
    onKick: Math.floor(pos) !== Math.floor(pos - DB), kick: Math.exp(-(pos - Math.floor(pos)) * 8) });
  return Object.assign({ audio: a, t: 3 + i * dt, beats: pos - 40, travel: 7 + i * dt * 2, dt, colors, variant, story }, change) as Frame;
}

/** The uniforms that make the picture, copied (vectors as arrays). */
function snap(s: Scene): Record<string, unknown> {
  const u = uniforms(s), o: Record<string, unknown> = {};
  Object.keys(u).forEach(function (k) {
    const v = u[k].value;
    if (v instanceof THREE.Texture) return;
    o[k] = v instanceof THREE.Vector4 ? [v.x, v.y, v.z, v.w] : v;
  });
  return o;
}
function vec(s: Scene, k: string): THREE.Vector4 { return uniforms(s)[k].value as THREE.Vector4; }

/** Plays chapters one after another ([name, beats]) and calls `see` on every frame. */
function play(s: Scene, chapters: Array<[Chapter, number]>, see: (at: { i: number; story: Story; beat: number }) => void): void {
  let i = 0, from: Chapter | null = null, drops = 0;
  for (const [c, len] of chapters) {
    if (c === 'drop') drops++;
    for (let n = 0; n * DB < len; n++, i++) {
      const story = tell(c, n * DB, len, drops, { from });
      s.update(frame(i, story));
      see({ i, story, beat: n * DB });
    }
    from = c;
  }
}

/** The angle between the sun and the moon the shader is given. */
function apart(s: Scene): number {
  const sun = vec(s, 'uSun'), moon = vec(s, 'uMoon');
  const c = Math.cos(sun.y) * Math.cos(moon.y) * Math.cos(sun.x - moon.x) + Math.sin(sun.y) * Math.sin(moon.y);
  return Math.acos(Math.min(1, c));
}

// The states, as the story words them. Each is looked at ten bars in and after four minutes: it holds.
const STATES: Array<{ chapter: Chapter; drops: number; is: (s: Scene) => Record<string, boolean> }> = [
  { chapter: 'intro', drops: 0, is: (s) => ({
    'the sun is under the horizon': vec(s, 'uSun').y < -vec(s, 'uSun').z, 'it is night': vec(s, 'uSky').x > 0.6,
    'a glow stands behind the monument': vec(s, 'uSky').z > 0.3, 'the monument is small and dark': vec(s, 'uMon').x < 0.4 && vec(s, 'uMon').y === 0 && vec(s, 'uMon').z === 0 }) },
  { chapter: 'groove', drops: 0, is: (s) => ({
    'the sun is up': vec(s, 'uSun').y > 0.09, 'no moon near it': apart(s) > 0.4,
    'the kick sends its rings': vec(s, 'uRingAmp').x > 0.5, 'the monument is small': vec(s, 'uMon').x < 0.4 }) },
  { chapter: 'breakdown', drops: 0, is: (s) => ({
    'we are high over the valley': vec(s, 'uCam').x > 15, 'the sun hangs low': vec(s, 'uSun').y > 0 && vec(s, 'uSun').y < 0.06,
    'the moon is up, and larger than the sun': vec(s, 'uMoon').y > 0.1 && vec(s, 'uMoon').z > 1.5 * vec(s, 'uSun').z,
    'violet, and mist': vec(s, 'uSky').y > 0.9 && vec(s, 'uLand').w > 0.9 }) },
  { chapter: 'drop', drops: 1, is: (s) => ({
    'total eclipse': vec(s, 'uEcl').x === 1 && vec(s, 'uSky').w === 1, 'the monument is as wide as the valley, and burns': vec(s, 'uMon').x > 1.1 && vec(s, 'uMon').z === 1,
    'it stands in its place': uniforms(s).uLift.value === 0 }) },
  { chapter: 'peak', drops: 1, is: (s) => ({
    'the eclipse stays': vec(s, 'uEcl').x === 1, 'long rays': vec(s, 'uShow').x > 0.7, 'the road is a river of light': vec(s, 'uLife').x === 1,
    'meteors': vec(s, 'uShow').y > 0.5, 'the monument burns': vec(s, 'uMon').z > 0.8 }) },
  { chapter: 'outro', drops: 1, is: (s) => ({
    'the sun has gone under': vec(s, 'uSun').y < -vec(s, 'uSun').z, 'the moon is up, nearly full': vec(s, 'uMoon').y > 0.2 && vec(s, 'uMoon').w > 0.7,
    'its light lies on the monument': vec(s, 'uMon').w > 0.9, 'no eclipse is left': vec(s, 'uEcl').x === 0 && vec(s, 'uSky').w === 0 }) },
];
test('horizon: every chapter is its own state, and holds it from ten bars to four minutes', function () {
  for (const st of STATES) for (const from of [null, 'intro', 'peak'] as Array<Chapter | null>) for (const len of [40, 552]) {
    const s = fresh();
    for (let i = 0; i * DB < len; i++) s.update(frame(i, tell(st.chapter, i * DB, len, st.drops, { from }), AT_REST, Math.floor(i * DB / 16)));
    const is = st.is(s);
    Object.keys(is).forEach(function (what) { assert.ok(is[what], st.chapter + ' from ' + from + ' after ' + len + ' beats: not so: ' + what); });
  }
});

// The meeting. The build brings the moon onto the sun by its own progress and is total only at its end, whatever its
// length and whether or not the beats to the drop are known; the drop is total on its first frame.
test('horizon: the build takes the sun bite by bite, and is total only as it ends', function () {
  for (const len of [2, 16, 80, 640]) for (const known of [true, false]) {
    const s = fresh();
    let last = Infinity, bites = 0, n = 0;
    for (let i = 0; i * DB <= len; i++) {
      const b = i * DB;
      s.update(frame(i, tell('build', b, len, 0, known ? { from: 'breakdown' } : { from: 'breakdown', beatsLeft: null, toDrop: null })));
      const d = apart(s);
      assert.ok(d <= last + 1e-9, 'the moon goes back at beat ' + b + ' of ' + len);
      if (d < last - 1e-9) bites++;
      last = d; n++;
      if (known && b < len * 0.85) assert.equal(vec(s, 'uEcl').x, 0, 'a corona already at ' + b + ' of ' + len);
      assert.ok(vec(s, 'uEcl').x < 0.25, 'the corona is the drop\'s: only a thread of it shows before');
    }
    // with no known end it is at the last bead sooner, and waits there
    assert.ok(bites > n * (known ? 0.9 : 0.75), 'it moves all the way: ' + bites + ' of ' + n);
    assert.ok(last < 0.02, 'it ends on the sun: ' + last + ' at the end of ' + len);
    s.update(frame(n, tell('drop', 0, 16, 1, { from: 'build' })));
    assert.ok(apart(s) < 1e-6 && vec(s, 'uEcl').x === 1, 'total on the drop\'s first frame');
  }
});

// The last bars of the build and the first beat of the drop: the shadow runs down the valley to us, the sun is one last
// bead, everything holds its breath, and the light bursts out over a picture that is all there at once.
test('horizon: the shadow arrives, the last bead stays, the breath, the burst', function () {
  const s = fresh(), len = 64, front: number[] = [], bead: number[] = [], light: number[] = [];
  const at = (b: number): number => Math.round(b / DB);
  for (let i = 0; i * DB < len; i++) {
    s.update(frame(i, tell('build', i * DB, len, 0, { from: 'breakdown' })));
    front.push(vec(s, 'uLife').z); bead.push(vec(s, 'uEcl').z); light.push(vec(s, 'uCam2').w);
  }
  assert.ok(front[at(20)] >= 239 && front[at(40)] < 200 && front[at(40)] > 40 && front[front.length - 1] < 1, 'the shadow: far at first, on its way at beat 40, here at the end: ' + [front[at(20)], front[at(40)], front[front.length - 1]]);
  for (let i = 1; i < front.length; i++) assert.ok(front[i] <= front[i - 1] + 1e-9 || i * DB < 12, 'the shadow never runs back');
  assert.ok(Math.max.apply(null, bead.slice(0, at(50))) === 0 && bead[bead.length - 1] > 0.9, 'the last bead is lit in the last bars only, and stays until the drop: ' + bead[bead.length - 1]);
  assert.ok(light[at(60)] === 1 && light[light.length - 1] < 0.3, 'the breath: full light at beat 60, nearly none at the end: ' + light[light.length - 1]);
  assert.equal(s.bloom < 0.8, true, 'under the eclipse the bloom is down, or it fills the black of the moon');
  s.update(frame(at(len), tell('drop', 0, 16, 1, { from: 'build' })));
  const u = uniforms(s);
  assert.ok(vec(s, 'uEcl').w === 1 && vec(s, 'uCam2').w === 1 && (u.uLift.value as number) <= -36, 'the burst, on a monument still in the ground');
  assert.ok(vec(s, 'uMon').x > 1.1 && vec(s, 'uMon').z === 1 && vec(s, 'uLife').z === 0, 'as wide as the valley and burning from the first frame');
  for (let i = 1; i * DB < 2; i++) s.update(frame(at(len) + i, tell('drop', i * DB, 16, 1, { from: 'build' })));
  assert.ok(u.uLift.value === 0 && vec(s, 'uEcl').w < 0.1, 'two beats on it stands, and the burst is over: one hit');
});

// Any chapter after any other. Nothing jumps (but into the drop, which is a cut on its beat), and once there the
// picture is the one of a scene that came the straight way: nothing of where it was is left.
test('horizon: any chapter follows any other without a jump, and arrives', function () {
  // the most each part moves in all, over every chapter: one frame may take 6% of it
  const lo: Record<string, number> = {}, hi: Record<string, number> = {};
  const g = fresh();
  play(g, [['intro', 32], ['groove', 64], ['breakdown', 64], ['build', 64], ['drop', 16], ['peak', 64], ['outro', 64]], function () {
    const p = pose(g);
    for (const k in p) { lo[k] = k in lo ? Math.min(lo[k], p[k]) : p[k]; hi[k] = k in hi ? Math.max(hi[k], p[k]) : p[k]; }
  });
  for (const a of CHAPTERS) for (const b of CHAPTERS) {
    if (a === b) continue;
    const s = fresh();
    let was: Record<string, number> | null = null, end: { i: number; story: Story } | null = null;
    play(s, [[a, 37], [b, 48]], function (at) {
      const p = pose(s);
      for (const k in p) {
        assert.ok(Number.isFinite(p[k]), k + ' at ' + a + ' to ' + b + ' beat ' + at.beat);
        const span = hi[k] - lo[k];
        // the hit itself is meant to be sudden: the eruption, the burst, a bead breaking out on a phrase line
        const hit = (at.story.chapter === 'drop' && at.beat < 2 && (k === 'lift' || k === 'burst')) || (k === 'glint' && p[k] > (was ? was[k] : 0));
        if (was && span > 0 && !hit && !(at.story.chapter === 'drop' && at.beat === 0)) {
          assert.ok(Math.abs(p[k] - was[k]) <= 0.06 * span + 1e-9, k + ' jumps from ' + was[k] + ' to ' + p[k] + ' at beat ' + at.beat.toFixed(2) + ' of ' + b + ' after ' + a);
        }
      }
      was = p;
      end = at;
    });
    // the same place in the same chapter, on a scene that begins there
    const straight = fresh(), e = end as unknown as { i: number; story: Story };
    straight.update(frame(e.i, e.story));
    const p = pose(s), q = pose(straight);
    for (const k in p) assert.ok(Math.abs(p[k] - q[k]) < 1e-9, a + ' to ' + b + ': ' + k + ' is ' + p[k] + ', not ' + q[k]);
  }
});

// A new phrase (Frame.variant) is a new shot in the groove and the peak. The other chapters have none: a phrase line
// in the middle of the lift-off must not stop it and start it again.
test('horizon: where a chapter has no shots, a phrase line changes nothing', function () {
  for (const c of ['intro', 'breakdown', 'build', 'drop', 'outro'] as Chapter[]) {
    const one = fresh(), two = fresh();
    for (let i = 0; i * DB < 72; i++) {
      const b = i * DB, story = b < 24 ? tell('groove', b, 24, 0) : tell(c, b - 24, 48, 1, { from: 'groove' });
      one.update(frame(i, story, AT_REST, 0));
      two.update(frame(i, story, AT_REST, b < 24 ? 0 : Math.floor((b - 24) / 16)));
      assert.deepEqual(snap(two), snap(one), c + ' at beat ' + (b - 24).toFixed(1));
    }
  }
});

/** What the shader is given that decides how light the picture is and where the monument stands (no kick in it). */
function drawn(s: Scene): Record<string, number> {
  return { light: vec(s, 'uCam2').w, corona: vec(s, 'uEcl').x, bead: vec(s, 'uEcl').z, burst: vec(s, 'uEcl').w, dark: vec(s, 'uSky').w, night: vec(s, 'uSky').x, lift: (uniforms(s).uLift.value as number) / 40, bloom: s.bloom };
}
test('horizon: a chapter cut short leaves no flash: the light runs on from where it was', function () {
  for (const [a, beats, len] of [['build', 63.8, 64], ['build', 47.2, 48], ['drop', 0.4, 16], ['drop', 1, 16], ['peak', 40, 64]] as Array<[Chapter, number, number]>) for (const b of CHAPTERS) {
    if (a === b || b === 'drop') continue;
    const s = fresh();
    let i = 0;
    for (; i * DB < beats; i++) s.update(frame(i, tell(a, i * DB, len, 1, { from: 'breakdown' })));
    let was = drawn(s);
    for (let n = 0; n < 200; n++, i++) {
      s.update(frame(i, tell(b, n * DB, 64, 1, { from: a })));
      const now = drawn(s);
      // a bead of the sun is a flash of its own: it may come at once, it may not be cut
      for (const k in now) assert.ok(Math.abs(now[k] - was[k]) <= 0.12 || (k === 'bead' && now[k] > was[k]), a + ' cut at ' + beats + ' for ' + b + ', frame ' + n + ': ' + k + ' goes from ' + was[k].toFixed(2) + ' to ' + now[k].toFixed(2));
      was = now;
    }
  }
});

// From the microphone nobody knows when the drop comes: p of a build creeps towards 1 and stays there. That is a
// thin crescent and its bead, held; never the dark of the last beat before a drop that is known.
test('horizon: a build whose end is not known never goes dark while it waits', function () {
  for (const len of [16, 48, 80, 200]) {
    const s = fresh();
    for (let i = 0; i * DB < len; i++) {
      const b = i * DB;
      s.update(frame(i, tell('build', b, len, 0, { from: 'breakdown', p: 1 - Math.pow(0.5, b / 6), beatsLeft: null, toDrop: null, source: 'microphone' })));
      assert.ok(vec(s, 'uCam2').w > 0.95, 'the light is ' + vec(s, 'uCam2').w + ' at beat ' + b.toFixed(1) + ' of ' + len);
    }
    assert.ok(vec(s, 'uEcl').z > 0.5 || len < 40, 'the last bead waits for the drop: ' + vec(s, 'uEcl').z);
  }
});

test('horizon: a deck that jumps inside a chapter moves the picture there, it does not cut', function () {
  for (const c of CHAPTERS) {
    const s = fresh();
    let i = 0;
    for (; i * DB < 60; i++) s.update(frame(i, tell(c, i * DB, 64, 1, { from: 'groove' })));
    const before = pose(s);
    s.update(frame(i, tell(c, 8, 64, 1, { from: 'groove' })));
    const after = pose(s);
    for (const k in before) assert.ok(Math.abs(after[k] - before[k]) <= 0.02 * Math.max(1, Math.abs(before[k]), k === 'front' ? 240 : 0), c + ': ' + k + ' cuts from ' + before[k] + ' to ' + after[k]);
  }
});

// The loudness (audio.intensity) rises over some beats after a breakdown: the drop's own ring and its speed do not wait.
test('horizon: the drop hits in full on its first kick, however quiet the breakdown left the room', function () {
  const ring = function (intensity: number): number {
    const s = fresh(), f = frame(0, tell('drop', 0, 16, 1, { from: 'build' }));
    f.audio = Object.assign({}, f.audio, { intensity, onKick: true });
    s.update(f);
    // the shader's loudness is the scene's own uInt, not the page's
    const mat = (s.scene.children[0] as THREE.Mesh).material as THREE.ShaderMaterial;
    assert.equal(mat.uniforms.uInt.value, 1, 'the shader hears the drop in full in a room at ' + intensity);
    return vec(s, 'uRingAmp').x;
  };
  assert.ok(ring(0.1) > 1 && ring(0.1) === ring(1), 'the ring of the drop\'s kick: ' + ring(0.1) + ' in a quiet room, ' + ring(1) + ' in a loud one');
});

test('horizon: the second breakdown, the second drop and the peak after it are bigger than the first', function () {
  const at = function (c: Chapter, drops: number): Scene { const s = fresh(); s.update(frame(0, tell(c, 14, 16, drops, { from: 'groove' }))); return s; };
  assert.ok(vec(at('breakdown', 1), 'uMoon').z > vec(at('breakdown', 0), 'uMoon').z, 'a larger moon');
  const early = function (drops: number): number { const s = fresh(); s.update(frame(0, tell('breakdown', 4, 64, drops, { from: 'groove' }))); return vec(s, 'uShow').z; };
  assert.ok(early(1) > 0.5 && early(0) === 0 && vec(at('breakdown', 1), 'uShow').z > vec(at('breakdown', 0), 'uShow').z + 0.2, 'curtains of aurora from its first beats, and more of them');
  for (const c of ['drop', 'peak'] as Chapter[]) {
    assert.ok(vec(at(c, 2), 'uEcl').y > vec(at(c, 1), 'uEcl').y, c + ': the corona reaches farther');
    assert.ok(vec(at(c, 2), 'uShow2').y * vec(at(c, 2), 'uShow').w > 0.9 && vec(at(c, 1), 'uShow2').y === 0, c + ': the planets stand in a line');
    assert.ok(vec(at(c, 2), 'uSun').z > vec(at(c, 1), 'uSun').z, c + ': the eclipse is larger');
  }
  for (const c of CHAPTERS) assert.deepEqual(snap(at(c, 7)), snap(at(c, 2)), c + ': a third time is the second, however many drops there were');
});

test('horizon: a story at its edges is finite and in bounds (no length, past its end, before its start, a thousand beats)', function () {
  const froms: Array<Chapter | null> = [null, ...CHAPTERS];
  for (const c of CHAPTERS) for (const drops of [0, 1, 7]) for (const from of froms) {
    const s = fresh();
    [[0, 0], [-3, 16], [20, 16], [1000, 1001], [0.001, 0.002]].forEach(function (x, i) {
      s.update(frame(i * 7, tell(c, x[0], x[1], drops, i % 2 ? { from, beatsLeft: null } : { from })));
      const u = uniforms(s), at = c + ' ' + x + ' from ' + from;
      Object.keys(u).forEach(function (k) { finite(k + ' at ' + at, u[k].value); });
      assert.ok(vec(s, 'uSun').z > 0.1 && vec(s, 'uMoon').z > 0.1 && vec(s, 'uMon').x > 0.3 && vec(s, 'uCam2').y > 0.8 && vec(s, 'uCam').x >= 0.6, 'a size or the lens out of bounds at ' + at);
      for (const v of [vec(s, 'uSky').x, vec(s, 'uSky').w, vec(s, 'uEcl').x, vec(s, 'uEcl').z, vec(s, 'uEcl').w, vec(s, 'uCam2').w]) assert.ok(v >= 0 && v <= 1, 'a share of light is ' + v + ' at ' + at);
    });
  }
});

// ------------------------------------------------------------------ the way from one picture to the next
// THE CLASS: a blend of two states that can leave the range between them. The way was "the target plus an offset that
// fades": while the target moved too, that ran past both ends (a loop in a build piled it up at every repeat, until the
// light was under zero and the scene black; a moon's radius went through zero). Every value of the picture is followed
// frame by frame: it lies between what was shown as the move began and where the story wants it now.
interface Leg { chapter: Chapter; from: number; to: number; len: number }
/** A build, and then its last `n` beats again, `times` times. */
function loop(len: number, n: number, times: number): Leg[] {
  const legs: Leg[] = [{ chapter: 'build', from: 0, to: len, len }];
  for (let i = 0; i < times; i++) legs.push({ chapter: 'build', from: len - n, to: len, len });
  return legs;
}
function whole(chapter: Chapter, len: number, upTo = len): Leg { return { chapter, from: 0, to: upTo, len }; }
const WAYS: Array<{ name: string; legs: Leg[] }> = [
  { name: 'the last beat of a build, looped', legs: loop(32, 1, 8) },
  { name: 'the last 2 beats of a build, looped', legs: loop(32, 2, 6) },
  { name: 'the last 4 beats of a build, looped', legs: loop(16, 4, 6) },
  { name: 'the last 2 beats of a long build, looped, then the drop', legs: loop(64, 2, 5).concat(whole('drop', 16)) },
  { name: 'the first beat of a drop, looped', legs: [whole('build', 16), whole('drop', 16, 1), whole('drop', 16, 1), whole('drop', 16, 1), whole('drop', 16)] },
  { name: 'an outro, then a build of 2 beats', legs: [whole('outro', 40), whole('build', 2), whole('drop', 16)] },
  { name: 'an outro, then a build of 3 beats', legs: [whole('outro', 40), whole('build', 3), whole('drop', 16)] },
  { name: 'an intro cut short by a build', legs: [whole('intro', 88, 4), whole('build', 16)] },
  { name: 'a peak, then a build', legs: [whole('peak', 40), whole('build', 8)] },
  { name: 'a drop, then a build', legs: [whole('drop', 16), whole('build', 16)] },
  { name: 'a groove, then an outro', legs: [whole('groove', 40), whole('outro', 8)] },
];
for (const a of CHAPTERS) for (const b of CHAPTERS) if (a !== b) WAYS.push({ name: a + ', then 8 beats of ' + b, legs: [whole(a, 24), whole(b, 8)] });

test('horizon: on the way from one picture to the next every value stays between the two', function () {
  const twin = fresh();
  for (const w of WAYS) {
    const s = fresh();
    let i = 0, drops = 1, from: Chapter | null = null, prev: Leg | null = null;
    let was: Record<string, number> = {}, start: Record<string, number> | null = null;
    for (const leg of w.legs) {
      if (prev && prev.chapter !== leg.chapter) { from = prev.chapter; if (leg.chapter === 'drop') drops++; }
      if (prev) start = was; // a move begins: from what was on the screen
      prev = leg;
      for (let n = 0; leg.from + n * DB < leg.to; n++, i++) {
        const f = frame(i, tell(leg.chapter, leg.from + n * DB, leg.len, drops, { from }));
        s.update(f);
        // where the story wants everything now: the picture of a scene that begins here
        twin.enter();
        (twin as unknown as { seed: number }).seed = 0;
        twin.update(f);
        const p = pose(s), to = pose(twin), at = w.name + ', beat ' + (leg.from + n * DB).toFixed(2) + ' of ' + leg.chapter;
        for (const k in p) {
          const a = start ? start[k] : to[k];
          assert.ok(p[k] >= Math.min(a, to[k]) - 1e-9 && p[k] <= Math.max(a, to[k]) + 1e-9,
            at + ': ' + k + ' is ' + p[k].toFixed(3) + ', not between ' + a.toFixed(3) + ' and ' + to[k].toFixed(3));
        }
        // and what the shader divides by is never near zero, a share of light never outside 0 to 1
        assert.ok(vec(s, 'uSun').z > 0.1 && vec(s, 'uMoon').z > 0.1 && vec(s, 'uMon').x > 0.3 && vec(s, 'uCam2').y > 0.8, at + ': a radius, the monument or the lens is near zero');
        for (const x of [vec(s, 'uCam2').w, vec(s, 'uSky').x, vec(s, 'uSky').y, vec(s, 'uSky').z, 0.5 + 0.5 * vec(s, 'uMoon').w]) assert.ok(x >= 0 && x <= 1, at + ': a share of light is ' + x);
        was = p;
      }
    }
  }
});

// ---- the shader's own text, run here
type Scope = Record<string, unknown>;
interface Xyz { x: number; y: number; z: number }
const GL: Scope = {
  abs: Math.abs, floor: Math.floor, sin: Math.sin, min: Math.min, max: Math.max, sign: Math.sign, TAU: 2 * Math.PI, ROAD: 6.5, WZ: 0.000383495197,
  smoothstep: function (a: number, b: number, x: number): number { const c = Math.min(1, Math.max(0, (x - a) / (b - a))); return c * c * (3 - 2 * c); },
  hash11: function (q: number): number { let x = q * 0.1031; x -= Math.floor(x); x *= x + 33.33; x *= x + x; return x - Math.floor(x); },
  vec2: function (x: number, y: number) { return { x, y }; },
  vec3: function (x: number, y: number, z: number) { return { x, y, z }; },
};
/** `code` made with these names in scope. */
function made(code: string, scope: Scope): unknown {
  const all = Object.assign({}, GL, scope), names = Object.keys(all);
  return new Function(...names, 'return (' + code + ');')(...names.map(function (n) { return all[n]; }));
}
/** A small function of the shader (numbers and .x .y .z only) as one of this language. */
function shaderFunction<R>(name: string, args: string, scope: Scope): (xz: { x: number; y: number }, dz: number) => R {
  const m = new RegExp('\\n(?:float|vec3) ' + name + '\\([^)]*\\) \\{[^\\n]*\\n([\\s\\S]*?)\\n\\}').exec(SHADER);
  assert.ok(m, 'the shader has a ' + name + '()');
  const body = m![1].replace(/\/\/[^\n]*/g, '').replace(/\b(?:float|vec2|vec3) (\w+) =/g, 'let $1 =');
  return made('function(' + args + ') {' + body + '}', scope) as (xz: { x: number; y: number }, dz: number) => R;
}
function part(what: string, re: RegExp): string { const m = re.exec(SHADER); assert.ok(m, 'found in the shader: ' + what); return m![1]; }

// THE CLASS: one place still measures the old straight road after the ground got a shore and a bend. The village's lamps
// lay on the open lake. Nothing that stands on the land may stand on the water, wherever the water is.
test('horizon: no lamp and no hill stands on the lake or on the river', function () {
  const lamp = part('where the village lamps are', /if \(town > 0\.01 && (.+)\) \{/);
  const grounds = [
    { name: 'the outro\'s lake', uLife: { x: 0 }, uShow2: { w: 1 }, uLand: { x: 0.24 }, D: 441 },
    { name: 'the peak\'s river', uLife: { x: 1 }, uShow2: { w: 0 }, uLand: { x: 0.33 }, D: 242 },
    { name: 'the river as it fades into a breakdown', uLife: { x: 0.6 }, uShow2: { w: 0 }, uLand: { x: 0.25 }, D: 330 },
    { name: 'the groove\'s road', uLife: { x: 0 }, uShow2: { w: 0 }, uLand: { x: 0.2 }, D: 441 },
  ];
  const wrong: string[] = [];
  for (const g of grounds) for (const noise of [0, 0.5, 1]) for (const cam of [-8, 0, 8]) {
    const scope: Scope = Object.assign({ vnoise: function () { return noise; }, uCam: { y: cam } }, g);
    scope.shore = shaderFunction<number>('shore', 'xz', scope);
    const water = shaderFunction<Xyz>('water', 'xz, dz', scope);
    scope.water = water;
    const valley = shaderFunction<number>('valley', 'xz, dz', scope);
    const lampAt = made('function(P, rx0, wide) { return ' + lamp + '; }', scope) as (P: { x: number }, rx0: number, wide: number) => boolean;
    let wet = 0, lamps = 0, hills = 0;
    for (let dz = 4; dz < 240; dz += 3) for (let x = -90; x <= 90; x += 1.5) {
      const xz = { x, y: -1000 - dz * 7.3 }, w = water(xz, dz);
      if (Math.abs(w.x) >= w.y) continue;
      wet++;
      if (lampAt({ x }, w.x, w.y)) lamps++;
      if (valley(xz, dz) > 0) hills++;
    }
    assert.ok(wet > 300, g.name + ': water was looked at: ' + wet);
    if (lamps || hills) wrong.push(g.name + ' (noise ' + noise + ', camera at ' + cam + '): of ' + wet + ' places on the water ' + lamps + ' may hold a lamp and ' + hills + ' a hill');
  }
  assert.deepEqual(wrong, []);
});

// The bead of the sun on a phrase line of the peak. The phrases count from the last drop (audio.beatIndex), which can lie
// on any beat of audio.beatPos: the bead must break out ON the line, also when the shot changes there (it always does),
// and stay in its place on the moon's edge until it is gone.
test('horizon: the peak\'s bead breaks out on the phrase line and stays where it is, wherever the drop lay', function () {
  const turn = part('where on the edge the bead is', /float turn = ([^;]+);[^\n]*\n\s*float rim =/);
  const where = made('function(uBP, uTurn) { return ' + turn + '; }', {}) as (uBP: number, uTurn: number) => number;
  const wrong: string[] = [];
  for (let origin = 40; origin < 56; origin++) {
    const s = fresh();
    let place = NaN, lit = 0, dark = '', leap = '';
    for (let i = 0; i * DB < 60; i++) {
      const pos = origin + 16 + i * DB, idx = Math.floor(pos) - origin;
      const f = frame(i, tell('peak', i * DB, 128, 1, { from: 'drop' }), AT_REST, Math.floor(idx / 16));
      f.audio = Object.assign({}, f.audio, { beatPos: pos, beatPhase: pos - Math.floor(pos), beatIndex: idx });
      s.update(f);
      const into = (idx % 16) + (pos - Math.floor(pos)), z = vec(s, 'uEcl').z;
      if (i * DB > 14 && into < DB && z < 0.6) dark = 'on the line at beat ' + idx + ' the bead is ' + z.toFixed(2);
      const now = where(((pos % 4096) + 4096) % 4096, uniforms(s).uTurn ? uniforms(s).uTurn.value as number : NaN);
      if (into > 2 * DB && into < 3) { lit++; if (now !== place) leap = 'it leaps along the edge ' + into.toFixed(2) + ' beats into a phrase'; }
      place = now;
    }
    assert.ok(lit > 100, 'beads were looked at: ' + lit);
    if (dark || leap) wrong.push('a drop on beat ' + origin + ': ' + [dark, leap].filter(Boolean).join('; '));
  }
  assert.deepEqual(wrong, []);
});

// In totality the moon is a little larger than the sun: the bead must stand on the edge one sees, or the mask that keeps
// its light off the black moon takes the bead itself.
test('horizon: the peak\'s bead stands on the moon\'s visible edge, at full strength', function () {
  const rim = part('how far from the sun\'s centre the bead is', /float rim = ([^;]+);/), mask = part('what the black moon hides of it', /bead \*= ([^;]+);/);
  for (const drops of [1, 2]) {
    const s = fresh();
    s.update(frame(0, tell('peak', 32, 128, drops, { from: 'drop' })));
    const scope: Scope = { uEcl: vec(s, 'uEcl'), uMoon: vec(s, 'uMoon'), R: vec(s, 'uSun').z, away: null, length: function () { return apart(s); } };
    const at = made(rim, scope) as number, shown = made(mask, Object.assign({ mr: at / vec(s, 'uMoon').z }, scope)) as number;
    assert.equal(at, vec(s, 'uMoon').z, 'after drop ' + drops + ' the bead stands ' + at + ' out, the moon\'s edge is at ' + vec(s, 'uMoon').z);
    assert.ok(shown > 0.99, 'after drop ' + drops + ' only ' + shown.toFixed(2) + ' of the bead is left at its heart');
  }
});

// While the river gives way to the lake both are there: the lake's two shores are told apart from the middle of the water,
// wherever that has bent to, not from the old middle of the valley.
test('horizon: the water\'s width makes no step anywhere but in its own middle', function () {
  // the two shores as unlike as they can be: the noise is 1 on one side, 0 on the other
  const scope: Scope = { vnoise: function (p: { y: number }) { return p.y === 12 || p.y === 23 ? 1 : 0; }, uLife: { x: 0.5 }, uShow2: { w: 0.5 } };
  scope.shore = shaderFunction<number>('shore', 'xz', scope);
  const water = shaderFunction<Xyz>('water', 'xz, dz', scope);
  let looked = 0;
  for (let dz = 20; dz < 240; dz += 4) for (let x = -20; x < 20; x += 0.25) {
    const y = -1000 - dz * 7.3, a = water({ x: x - 0.01, y }, dz), b = water({ x: x + 0.01, y }, dz);
    if (a.x < 0 && b.x > 0) continue; // the middle of the water
    looked++;
    assert.ok(Math.abs(a.y - b.y) < 0.01, 'at x ' + x + ', ' + dz + ' off, ' + a.x.toFixed(1) + ' from the middle, the water is ' + a.y.toFixed(1) + ' wide on one side and ' + b.y.toFixed(1) + ' on the other');
  }
  assert.ok(looked > 5000, 'places were looked at: ' + looked);
});

// The page splits the picture's colours on every kick. On a night full of small stars that is what one sees of a kick, so
// the scene takes less of it there; it takes all of it where the split is part of the hit; and it glides between the two.
test('horizon: it takes less of the page\'s colour split under the stars of the intro and the outro, all of it on the drop', function () {
  const at = function (c: Chapter, beats: number): number { const s = fresh(); s.update(frame(0, tell(c, beats, 64, 1, { from: c === 'outro' ? 'peak' : 'intro' }))); return s.split === undefined ? 1 : s.split; };
  assert.ok(at('intro', 8) <= 0.5 && at('intro', 60) <= 0.5 && at('outro', 40) <= 0.5, 'under the stars: ' + [at('intro', 8), at('intro', 60), at('outro', 40)]);
  for (const c of ['groove', 'drop', 'peak'] as Chapter[]) assert.equal(at(c, 40), 1, c);
  const s = fresh();
  let was = -1;
  play(s, [['intro', 16], ['groove', 32], ['breakdown', 32], ['build', 32], ['drop', 16], ['peak', 32], ['outro', 40]], function (x) {
    const now = s.split === undefined ? 1 : s.split;
    assert.ok(now > 0 && now <= 1, 'a share: ' + now);
    if (was >= 0 && !(x.story.chapter === 'drop' && x.beat === 0)) assert.ok(Math.abs(now - was) < 0.05, 'the split steps from ' + was + ' to ' + now + ' at beat ' + x.beat.toFixed(2) + ' of ' + x.story.chapter);
    was = now;
  });
});

// THE CLASS: something seen that switches with the chapter's name. The build's last bars shake the camera; a build cut
// short does not stop that in one frame.
test('horizon: the build\'s shake runs out when the build is cut short, it does not stop', function () {
  const s = fresh();
  let i = 0;
  const shaken = function (): number { return Math.abs(vec(s, 'uCam').w - pose(s).pitch - Math.sin((3 + (i - 1) / 60) * 0.13) * 0.006); };
  let before = 0, after = 0;
  for (; i * DB < 63; i++) { s.update(frame(i, tell('build', i * DB, 64, 1, { from: 'breakdown' }))); if (i * DB > 62) { i++; before = Math.max(before, shaken()); i--; } }
  for (let n = 0; n < 12; n++) { s.update(frame(i, tell('breakdown', n * DB, 64, 1, { from: 'build' }))); i++; after = Math.max(after, shaken()); }
  assert.ok(before > 0.003, 'the build shakes: ' + before);
  assert.ok(after > 0.5 * before, 'in the next fifth of a second it shakes by ' + after.toFixed(5) + ', in the build by ' + before.toFixed(5));
});

// THE CLASS: a long chapter that holds one picture. A breakdown can last two minutes, a peak longer: what the audience
// sees goes on with the story's p all the way, so that the end of a chapter is a place its beginning was not.
test('horizon: a long chapter is somewhere else early, in the middle and late', function () {
  const at = function (c: Chapter, share: number, len: number): Scene {
    const s = fresh();
    s.update(frame(0, tell(c, share * len, len, c === 'peak' ? 1 : 0, { from: c === 'peak' ? 'drop' : 'groove' })));
    return s;
  };
  const ways: Array<{ chapter: Chapter; len: number; what: string; see: (s: Scene) => number; least: number }> = [
    { chapter: 'breakdown', len: 160, what: 'the moon climbs', see: (s) => vec(s, 'uMoon').y, least: 0.05 },
    { chapter: 'breakdown', len: 160, what: 'it fills', see: (s) => vec(s, 'uMoon').w, least: 0.1 },
    { chapter: 'breakdown', len: 160, what: 'night comes', see: (s) => vec(s, 'uSky').x, least: 0.08 },
    { chapter: 'breakdown', len: 160, what: 'we rise', see: (s) => pose(s).h, least: 3 },
    { chapter: 'groove', len: 256, what: 'the sun climbs', see: (s) => vec(s, 'uSun').y, least: 0.04 },
    { chapter: 'peak', len: 288, what: 'the eclipse comes nearer', see: (s) => vec(s, 'uSun').z, least: 0.01 },
    { chapter: 'peak', len: 288, what: 'the corona reaches farther', see: (s) => vec(s, 'uEcl').y, least: 0.15 },
  ];
  const still: string[] = [];
  for (const w of ways) {
    const early = w.see(at(w.chapter, 0.3, w.len)), middle = w.see(at(w.chapter, 0.6, w.len)), late = w.see(at(w.chapter, 0.95, w.len));
    if (!(middle - early >= w.least && late - middle >= w.least)) still.push(w.chapter + ', ' + w.what + ': ' + [early, middle, late].map(function (x) { return x.toFixed(3); }).join(', ') + ' (at least ' + w.least + ' each time)');
  }
  assert.deepEqual(still, []);
});

// A deck cued in four beats before the drop: the way into the build is as long as what is left of it, so the sun is down
// to its last bead when the drop comes.
test('horizon: cued in late, a chapter still gets where it is going before it ends', function () {
  for (const from of CHAPTERS) for (const left of [2, 4, 8]) {
    if (from === 'build') continue;
    const s = fresh(), len = 32;
    let i = 0;
    for (; i * DB < 30; i++) s.update(frame(i, tell(from, i * DB, 64, 1, { from: 'groove' })));
    for (let n = 0; n * DB < left; n++, i++) s.update(frame(i, tell('build', len - left + n * DB, len, 1, { from })));
    assert.ok(vec(s, 'uEcl').z > 0.9, 'from ' + from + ' into the last ' + left + ' beats of a build: the bead is at ' + vec(s, 'uEcl').z.toFixed(2) + ', the moon ' + apart(s).toFixed(3) + ' off the sun');
  }
});

// The microphone hears a build late and does not know its end: after some 9 beats its p stands at about two thirds when
// the drop falls. The sun must be nearly gone by then all the same.
test('horizon: a build heard by the microphone has nearly covered the sun when the drop falls at two thirds of it', function () {
  const s = fresh();
  let i = 0;
  for (; i * DB < 14; i++) s.update(frame(i, tell('breakdown', i * DB, 0, 0, { from: 'groove', p: 1 - Math.exp(-i * DB / 40), beatsLeft: null })));
  for (let n = 0; n * DB < 9; n++, i++) s.update(frame(i, tell('build', n * DB, 0, 0, { from: 'breakdown', p: 0.67 * n * DB / 9, beatsLeft: null, toDrop: null })));
  const d = apart(s), R = vec(s, 'uSun').z;
  assert.ok(d < 0.6 * R, 'the moon is ' + d.toFixed(3) + ' off a sun of radius ' + R.toFixed(3));
});

// The monument is far off, farther than the ground is drawn: below its foot the ground is still in front of it.
test('horizon: the monument ends at the ground, also when it stands past the ground\'s reach', function () {
  const seen = made('function(tm, tg, tFloor) { return ' + part('what of the monument is seen', /float lc = ([^;]+);/) + '; }', {}) as (tm: number, tg: number, tFloor: number) => number;
  assert.equal(seen(441, 1e5, 300), 0, 'a ray that meets the ground at 300 does not see a monument at 441');
  assert.equal(seen(441, 1e5, 1e5), 1, 'one over the horizon does');
  assert.equal(seen(441, 90, 300), 0, 'one that meets a hill does not');
});

// A build may begin between two beats, and from the microphone it slows down as it goes. The step of each beat grows out
// of nothing, never snaps, and never pulls the moon back.
test('horizon: the moon\'s steps on the beat neither snap nor go back, wherever between two beats the build began', function () {
  for (const mic of [false, true]) for (const off of [0, 0.2, 0.35, 0.6, 0.9]) {
    const s = fresh(), len = 32;
    let was = NaN;
    for (let i = 0; i * DB < 24; i++) {
      const b = i * DB, pos = 40 + off + b;
      const f = frame(i, tell('build', b, len, 0, mic ? { from: 'breakdown', p: 1 - Math.pow(0.5, b / 6), beatsLeft: null, toDrop: null } : { from: 'breakdown' }));
      f.audio = Object.assign({}, f.audio, { beatPos: pos, beatPhase: pos - Math.floor(pos), beatIndex: Math.floor(pos) });
      s.update(f);
      const az = vec(s, 'uMoon').x / 0.4;           // 1 as the build begins, 0 at its end
      if (i > 0) {
        const at = (mic ? 'microphone' : 'decks') + ', begun ' + off + ' into a beat, beat ' + b.toFixed(2) + ': ';
        const most = 4.2 * DB * (mic ? 2 * Math.LN2 / 6 : 1 / len);
        assert.ok(was - az <= most, at + 'a snap of ' + (was - az).toFixed(4) + ' (at most ' + most.toFixed(4) + ' a frame)');
        assert.ok(az <= was + 1e-9, at + 'the moon goes back');
      }
      was = az;
    }
  }
});

// ------------------------------------------------------------------ its own exit and entrance
// It leaves by its SUNSET from any chapter: the sun and the moon go under, night falls, the letters light up. It
// comes in the same way backwards, dark. On a drop, its ERUPTION. Each is a pure function of Frame.exit / arrive over
// the picture as it is: a change that runs back leaves the show as if it never moved.
function own(moment: Change['moment'], side: 'exit' | 'arrive', x: number, beats: number): Change {
  return side === 'exit' ? { exit: x, arrive: 1, moment, own: true, moveBeats: beats } : { exit: 0, arrive: x, moment, own: true, moveBeats: beats };
}
/** `n` frames from 20 beats into a chapter on, with a change at every frame. */
function during(c: Chapter, change: (i: number) => Change, n = 90): Scene {
  const s = fresh();
  for (let i = 0; i < n; i++) s.update(frame(i, tell(c, 20 + i * DB, 64, 1, { from: 'groove' }), change(i)));
  return s;
}

test('horizon: it has a story of its own, draws its own bang, and declares its own way out and in', function () {
  const s = horizon() as Scene & { story?: unknown };
  assert.deepEqual(s.story, { drop: 'own' });
  assert.deepEqual(s.moves, {
    exit: { break: { own: 12, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
  });
});

test('horizon: at rest, under a hand-over not its own, and at the ends of its own moves, the usual picture', function () {
  const ways: Array<{ name: string; change: (i: number) => Change }> = [
    { name: 'a hand-over not its own, leaving', change: (i) => ({ exit: (i % 100) / 100, arrive: 1, moment: 'phrase', own: false, moveBeats: 4 }) },
    { name: 'a hand-over not its own, coming in', change: (i) => ({ exit: 0, arrive: (i % 100) / 100, moment: 'break', own: false, moveBeats: 16 }) },
    { name: 'its own sunset at its first frame', change: () => own('break', 'exit', 0, 12) },
    { name: 'its own way in at its last frame', change: () => own('phrase', 'arrive', 1, 6) },
    { name: 'its own eruption at its last frame', change: () => own('drop', 'arrive', 1, 1) },
  ];
  for (const c of CHAPTERS) {
    const rest = snap(during(c, () => AT_REST));
    for (const w of ways) assert.deepEqual(snap(during(c, w.change)), rest, c + ', ' + w.name);
  }
});

test('horizon: from any chapter its sunset ends in a calm night with the letters lit, and it comes in out of the dark', function () {
  for (const c of CHAPTERS) {
    const out = during(c, () => own('break', 'exit', 1, 12)), into = during(c, () => own('phrase', 'arrive', 0, 6));
    for (const s of [out, into]) {
      assert.ok(vec(s, 'uSun').y <= -vec(s, 'uSun').z && vec(s, 'uMoon').y <= -vec(s, 'uMoon').z, c + ': the sun and the moon are under the horizon');
      assert.ok(vec(s, 'uSky').x === 1 && vec(s, 'uSky').y === 0, c + ': night');
      assert.ok(vec(s, 'uMon').z === 0 && vec(s, 'uShow2').z === 0 && vec(s, 'uLife').x === 0 && vec(s, 'uEcl').w === 0, c + ': nothing burns, the river is out');
    }
    assert.equal(vec(out, 'uMon').y, 1, c + ': the letters are lit from within as it leaves');
    assert.equal(vec(into, 'uMon').y, 0, c + ': they are dark as it comes in');
    const half = during(c, () => own('phrase', 'arrive', 0.5, 6));
    assert.ok(vec(half, 'uMon').y <= vec(during(c, () => AT_REST), 'uMon').y, c + ': and never brighter than they will be');
    // the camera and the journey are not touched by it
    const rest = during(c, () => AT_REST);
    assert.deepEqual([snap(out).uCam, snap(out).uZ], [snap(rest).uCam, snap(rest).uZ], c + ': the traveller goes on');
  }
  const kick = during('groove', () => own('drop', 'arrive', 0, 1)), rest = during('groove', () => AT_REST);
  assert.ok((uniforms(kick).uLift.value as number) <= -36, 'the eruption begins under the ground');
  assert.deepEqual(Object.assign(snap(kick), { uLift: 0 }), snap(rest), 'and moves nothing else');
});

test('horizon: a change called off and run back leaves it exactly as if it never moved', function () {
  const x = (i: number, peak: number): number => i < 20 ? 0 : i < 80 ? (i - 20) / 60 * peak : i < 120 ? peak * (1 - (i - 80) / 40) : 0;
  for (const c of CHAPTERS) {
    const still = snap(during(c, () => AT_REST, 140));
    for (const peak of [0.6, 1]) assert.deepEqual(snap(during(c, (i) => i < 120 ? own('break', 'exit', x(i, peak), 12) : AT_REST, 140)), still, c + ': something of an exit called off at ' + peak + ' is left');
  }
});

// ------------------------------------------------------------------ the lights go down with the sun and the moon
// THE CLASS: a light that belongs to the sun is gone when the sun has set (one factor, SUN_UP: how much of the sun is
// over the horizon), one that belongs to the moon when the moon has (MOON_UP). The corona once stayed as an arc on the
// night horizon.
const LIGHTS: Array<{ light: string; term: RegExp }> = [
  { light: 'the sun\'s disk', term: /col = mix\(col, sc, disk \* slat \* SUN_UP\);/ },
  { light: 'its glow (the afterglow over the horizon)', term: /col \+= mix\(nB, nA, 0\.35\) \* glow \* lightOn \* SUN_UP;/ },
  { light: 'the clouds it lights from behind', term: /exp\(-sr \* 4\.0\) \* lightOn \* SUN_UP\)/ },
  { light: 'the corona and the long rays', term: /float cor = uEcl\.x \* SUN_UP;/ },
  { light: 'the drop\'s burst', term: /col \+= nW \* uEcl\.w \* SUN_UP/ },
  { light: 'the last bead', term: /bead = nW \* uEcl\.z \* SUN_UP/ },
  { light: 'the day round the horizon in totality', term: /DARK \* SUN_UP \* 0\.085/ },
  { light: 'the far ranges\' rim', term: /vec3 rimC = [^;]*\* SUN_UP \* lightOn \+ [^;]*MOON_UP/ },
  { light: 'the shafts through the letters', term: /return s \* step\(lpH, q\.y\) \* SUN_UP;/ },
  { light: 'the monument\'s back light and halo', term: /float back = [^;]*\* SUN_UP;/ },
  { light: 'the slopes\' light and glints', term: /float daylight = SUN_UP \*/ },
  { light: 'the corona on the slopes', term: /uEcl\.x \* SUN_UP;\s+\/\/ the corona's light/ },
  { light: 'the shadow\'s edge', term: /uLife\.w \* \(1\.0 - DARK\) \* SUN_UP \*/ },
  { light: 'the mist round the sun', term: /exp\(-azs \* azs \* 7\.0\) \* SUN_UP/ },
  { light: 'the motes it lights', term: /float fwd = [^;]*\* SUN_UP;/ },
  { light: 'the streak through it', term: /float sv = \(1\.0 - DARK\) \* SUN_UP;/ },
  { light: 'moonlight on the land', term: /float moonlight = MOON_UP \*/ },
  { light: 'moonlight in the mist', term: /float lamp = MOON_UP \*/ },
  { light: 'moonlight in the air', term: /\* MOON_UP \* clamp\(uMoon\.w, 0\.0, 1\.0\) \* NIGHT/ },
];
test('horizon: every light of the sun and of the moon goes under with it', function () {
  for (const l of LIGHTS) assert.ok(l.term.test(SHADER), l.light + ': its term does not go down with its body');
  assert.ok(/#define SUN_UP smoothstep\(-SUN_R, 0\.0, SUN_EL\)/.test(SHADER) && /#define MOON_UP smoothstep\(-uMoon\.z, /.test(SHADER), 'how much of a body is up is measured by its own radius');
});

// Whatever moves on the beat is counted by uBP (audio.beatPos), which starts again every 4096 beats: every period in
// the shader must fit in that whole, or the picture jumps once every half hour of music.
test('horizon: every pattern over the beats fits the 4096 beats uBP runs through', function () {
  const uses = SHADER.match(/uBP( [*/] [0-9.]+| \* TAU \/ [0-9.]+)/g) || [];
  assert.ok(uses.length > 7, 'the uses were found: ' + uses.length);
  for (const u of uses) {
    const n = Number(/([0-9.]+)$/.exec(u)![1]);
    const turns = u.indexOf('/') < 0 ? 4096 * n : 4096 / n;
    assert.equal(turns % 1, 0, u + ' makes ' + turns + ' turns');
  }
});

// ------------------------------------------------------------------ the real Moon and the real Milky Way
test('Horizon reads its photographs at a level it has worked out itself: they stand inside branches, where a pixel\'s neighbours tell nothing', function () {
  for (const map of ['uMoonMap', 'uMoonN', 'uNight', 'uNightStars']) {
    const reads = SHADER.match(new RegExp('(\\w+)\\(' + map + '\\b', 'g')) || [];
    assert.ok(reads.length > 0, map + ' is read');
    reads.forEach(function (r) { assert.equal(r, 'textureLod(' + map); });
  }
});

test('Horizon\'s night sky turns without a jump, and however long it is held the Milky Way stays in the frame', function () {
  const s = fresh(), turn = function (t: number): number {
    s.update(Object.assign(frame(0, tell('intro', 4, 64, 0)), { t }));
    return uniforms(s).uTurnSky.value as number;
  };
  let most = 0;
  for (let t = 0; t < 4 * 3600; t += 7.3) {
    const a = turn(t), b = turn(t + 1 / 60);
    assert.ok(Math.abs(b - a) < 0.0015 / 60, 'it turns ' + (b - a) + ' in a frame at ' + t + ' s');
    most = Math.max(most, Math.abs(a));
  }
  assert.ok(most > 0.1 && most < 0.2, 'as far as it goes: ' + most); // the core stands 0.23 left of the letters, the frame's edge is 0.6 away
});
