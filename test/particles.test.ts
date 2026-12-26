// Particles: its story (Frame.story), and its own exit and entrance.
//
// The story, first part below: every chapter is a state it glides to and can hold for minutes; any chapter can follow
// any other at any moment; the drop's first beat bursts out of one point, and the logo that comes out of it is big.
//
// The moves (artifacts/aphex-landing/briefs-20261128/transitions-interface.md): the logo comes
// apart into its sparks on a slow wind as it leaves (and the wind brings them back as it comes in); on a drop it
// bursts out of one point of light. What the contract asks of what the scene drives (its uniforms and its camera):
//  - while no own move plays it is exactly the usual show, whatever exit / arrive say;
//  - a move is a pure function of exit / arrive: a change called off leaves the show exactly where it never moved;
//  - a whole move is finite and bounded at the tempos of a set, with frames of dt 0 and a stall, and ends at home.
// The streaks reach back 50 ms (LAG in the scene): for that moment after a move is home, a spark's streak still shows
// the way it came (the state a moment ago, uP, and the camera a moment ago, uPrevVP); then that too is the usual one.
// Run with `npm test` (esbuild bundles this for node, then node --test runs it).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { AT_REST, Frame, Moment } from '../src/visualizer/scene';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';
import * as fs from 'node:fs';
import { Particles } from '../src/visualizer/scenes/particles';

type Rnd = () => number;
function lcg(seed: number): Rnd {
  let s = seed;
  return function () { s = (s * 16807) % 2147483647; return s / 2147483647; };
}
function withRandom<T>(r: Rnd, fn: () => T): T {
  const o = Math.random;
  Math.random = r;
  try { return fn(); } finally { Math.random = o; }
}

interface Show { p: Particles; rnd: Rnd }
const made: Particles[] = [];
/** Particles made once per slot (sampling its sparks takes a while) and entered afresh on a fixed random sequence,
 *  each with its own: two shows got this way play the same frames alike. */
function show(slot: number): Show {
  if (!made[slot]) made[slot] = withRandom(lcg(99), function () { const p = new Particles(); p.resize(1920, 1080); return p; });
  const p = made[slot];
  const rnd = lcg(4242);
  withRandom(rnd, function () { p.enter(); });
  (p as unknown as { trav: number }).trav = 0;   // the journey's distance is the one thing enter() carries on
  return { p, rnd };
}
function update(s: Show, f: Frame): void { withRandom(s.rnd, function () { s.p.update(f); }); }

/** Everything the scene drives, as numbers: its uniforms (sparks, sky, glow card) and its camera. */
function drawn(s: Show): Record<string, number[]> {
  type Vec = { toArray(): number[] };
  const o = s.p as unknown as Record<'u' | 'sky' | 'card' | 'bodyU' | 'orbU', Record<string, THREE.IUniform>>;
  const out: Record<string, number[]> = {};
  for (const set of ['u', 'sky', 'card', 'bodyU', 'orbU'] as const) {
    for (const k of Object.keys(o[set])) {
      const v = o[set][k].value;
      out[set + '.' + k] = typeof v === 'number' ? [v] : Array.isArray(v) ? (v as Vec[]).flatMap(function (x) { return x.toArray(); }) : (v as Vec).toArray();
    }
  }
  for (const m of ['cardMesh', 'bodyMesh'] as const) {
    const mesh = (s.p as unknown as Record<string, THREE.Mesh>)[m];
    out[m] = [mesh.visible ? 1 : 0, mesh.scale.x].concat(mesh.position.toArray());
  }
  out['camera.world'] = s.p.camera.matrixWorld.toArray();
  out['camera.projection'] = s.p.camera.projectionMatrix.toArray();
  return out;
}
/** The same, less the streak's tail (the state and the camera a moment ago). */
function withoutTail(d: Record<string, number[]>): Record<string, number[]> {
  const o = Object.assign({}, d);
  delete o['u.uP']; delete o['u.uPrevVP'];
  return o;
}

/** The live beat at `bpm`, advanced by each frame's dt (a stall jumps it on, as the page's clock does). */
class Clock {
  beatPos = 16.37;
  time = 0;
  constructor(public bpm: number) {}
  step(dt: number, breakdown: boolean, dropFlash = 0): AudioFrame {
    const before = this.beatPos;
    this.time += dt;
    this.beatPos += dt * this.bpm / 60;
    const bp = this.beatPos, fb = bp - Math.floor(bp), bi = Math.floor(bp);
    const onBeat = Math.floor(before) !== bi;
    return {
      time: this.time, dt, bpm: this.bpm, beatPos: bp, beatPhase: fb, beatIndex: bi, beatInBar: bi % 4,
      barPhase: ((bi % 4) + fb) / 4, beat: Math.exp(-fb * 5), kick: breakdown ? 0 : Math.exp(-fb * 8),
      bass: 0.6 + 0.3 * Math.sin(bp), mid: 0.5, high: 0.4 + 0.3 * Math.cos(bp * 2), level: 0.5,
      intensity: breakdown ? 0.15 : 1, dropFlash, micState: 'live', hasSignal: true, locked: true, confidence: 1,
      breakdown, onBeat, onKick: onBeat && !breakdown, onBar: onBeat && bi % 4 === 0, onPhrase: onBeat && bi % 16 === 0,
      onDrop: false, onBreakdown: false,
    };
  }
}

const COLORS = { a: new THREE.Color(1, 0.3, 0.85), b: new THREE.Color(0.16, 0.9, 1), c: new THREE.Color(0.42, 0, 1) };
function frame(a: AudioFrame, change: Partial<Frame>): Frame {
  return Object.assign({ audio: a, t: a.time, beats: a.beatPos - 16.37, travel: (a.beatPos - 16.37) * 0.9, dt: a.dt,
    colors: COLORS, variant: Math.floor(a.beatPos / 16), story: STORY_AT_REST }, AT_REST, change);
}
/** Its own move now: how far apart on the wind, how far the burst still is in its point. */
function move(s: Show): number[] { return drawn(s)['u.uS'].slice(16, 18); }

// ---- The story ----

/** Where the story's sparks are: read from the state the shaders are given. */
function at(s: Show): Record<'point' | 'big' | 'fire' | 'ash' | 'gather' | 'storm' | 'tight' | 'wings' | 'fold' | 'bar' | 'debris' | 'coal' | 'memory' | 'rise' | 'rage' | 'cool' | 'fill' | 'hush', number> {
  const d = drawn(s), u = d['u.uS'];
  return { point: u[17], big: u[18], fire: u[19], ash: u[20], gather: u[21], storm: u[22], tight: u[23], wings: u[24], fold: u[25], bar: u[26], debris: u[27], coal: u[31],
    memory: u[32], rise: u[33], rage: u[34], cool: u[35], fill: d['u.uFill'][0], hush: d['u.uHush'][0] };
}
const SHARES = ['point', 'fire', 'ash', 'gather', 'storm', 'tight', 'wings', 'fold', 'debris', 'coal', 'memory', 'rise', 'rage', 'cool', 'fill', 'hush'] as const;
const KICKLESS: Chapter[] = ['breakdown', 'build'];
/** Plays a chapter for `beats`, `len` beats long by the map (0: it has no length; null: nobody knows), and calls `each` after every frame. */
function play(s: Show, c: Clock, ch: Chapter, beats: number, len: number | null, from: Chapter | null, each: (st: Story) => void, start = 0, dt = 1 / 60): void {
  const t0 = c.beatPos;
  let first = true;
  while (first || c.beatPos - t0 < beats) {
    const a = c.step(dt, KICKLESS.indexOf(ch) >= 0);
    const beatsIn = first ? start : start + c.beatPos - t0;
    const p = len === null ? 1 - Math.exp(-beatsIn / 40) : len <= 0 ? 1 : Math.min(1, beatsIn / len);
    const st: Story = { chapter: ch, p, beatsIn, beatsLeft: len === null ? null : Math.max(0, len - beatsIn), toDrop: null,
      drops: ch === 'drop' || ch === 'peak' ? 1 : 0, vocal: 0, source: len === null ? 'microphone' : 'decks', entered: first, from };
    first = false;
    update(s, frame(a, { story: st }));
    each(st);
  }
}
function sound(s: Show, what: string): void {
  const d = drawn(s);
  for (const k of Object.keys(d)) assert.ok(d[k].every(Number.isFinite), what + ': ' + k + ' ' + d[k]);
  const x = at(s);
  for (const k of SHARES) assert.ok(x[k] >= 0 && x[k] <= 1, what + ': ' + k + ' ' + x[k]);
  assert.ok(x.big >= 1 && x.big <= 2.41, what + ': big ' + x.big);
  assert.ok(s.p.camera.position.length() < 34 && s.p.camera.position.y > -3.1, what + ': the camera stays near and over the floor ' + s.p.camera.position.toArray());
}
/** Where each chapter comes to rest (two decimals). */
const RESTS_AT: Record<Chapter, Partial<ReturnType<typeof at>>> = {
  intro: { ash: 0.24, big: 1, fire: 0, wings: 0, fill: 0.4 },
  groove: { ash: 0.07, storm: 0, big: 1, fire: 0, coal: 0, wings: 0, fold: 0, fill: 1, rise: 0, rage: 0, cool: 0 },
  breakdown: { ash: 1, storm: 0, fire: 0, coal: 0, wings: 0, rise: 1 },
  build: { ash: 1, storm: 1, tight: 1, fire: 0, wings: 0 },
  drop: { ash: 0, storm: 0, point: 0, big: 2.4, fire: 1, wings: 0.42 },
  peak: { ash: 0, storm: 0, big: 2.4, fire: 1, coal: 0, wings: 1, fold: 0, rage: 1 },
  outro: { ash: 0, big: 2.4, fire: 0.07, coal: 1, wings: 1, fold: 1, rage: 0, cool: 0.92 },
};
function restsAt(s: Show, ch: Chapter, what: string): void {
  const x = at(s), want = RESTS_AT[ch];
  for (const k of Object.keys(want) as Array<keyof typeof want>) assert.ok(Math.abs(x[k] - want[k]!) < 0.01, what + ': ' + k + ' ' + x[k] + ', wanted ' + want[k]);
}

test('Particles tells its own story and draws its own bang on the drop', function () {
  assert.deepEqual(show(0).p.story, { drop: 'own' });
});

for (const from of CHAPTERS) {
  test('Particles, from the middle of the ' + from + ' into every other chapter: sound on every frame, no jump, and it gets there', function () {
    for (const to of CHAPTERS) {
      if (to === from) continue;
      for (const mid of [3, 11]) {
        const s = show(0), c = new Clock(140);
        play(s, c, from, mid, 32, null, function () { sound(s, from); });
        let was = at(s);
        play(s, c, to, 40, 32, from, function (st) {
          const what = from + ' ' + mid + ' beats, ' + to + ' ' + st.beatsIn.toFixed(2);
          sound(s, what);
          const is = at(s);
          // it glides: nothing the sparks follow jumps, but for the drop's own first frame
          if (!(to === 'drop' && st.entered)) {
            for (const k of ['big', 'fire', 'ash', 'storm', 'tight', 'wings', 'fold', 'coal'] as const) assert.ok(Math.abs(is[k] - was[k]) < 0.03, what + ': ' + k + ' jumps from ' + was[k] + ' to ' + is[k]);
          }
          was = is;
        });
        restsAt(s, to, from + ' ' + mid + ' beats, then ' + to);
      }
    }
  });
}

test('Particles: every chapter can be held for four minutes, and something in it still moves', function () {
  for (const ch of CHAPTERS) {
    for (const len of [null, 32]) {
      const s = show(0), c = new Clock(140);
      let n = 0;
      play(s, c, ch, 560, len, null, function () { if (n++ % 30 === 0) sound(s, ch); }, 0, 1 / 30);
      if (len !== null) restsAt(s, ch, ch + ' held');
      const before = JSON.stringify(drawn(s)['u.uS']);
      play(s, c, ch, 1, len, ch, function () { /* */ }, 561, 1 / 30);
      assert.notEqual(JSON.stringify(drawn(s)['u.uS']), before, ch);
    }
  }
});

test('Particles: a chapter of no length, and one of two beats, divide by nothing', function () {
  for (const ch of CHAPTERS) {
    for (const len of [0, 2]) {
      const s = show(0), c = new Clock(174);
      play(s, c, 'outro', 4, 32, null, function () { /* */ });
      play(s, c, ch, 2, len, 'outro', function () { sound(s, ch + ' of ' + len); });
      play(s, c, 'groove', 34, 32, ch, function () { sound(s, 'after ' + ch); });
      restsAt(s, 'groove', 'after ' + ch + ' of ' + len);
    }
  }
});

test('Particles: the drop bursts out of one point on its first frame, from any chapter, and the logo that comes out is big and on fire', function () {
  for (const from of CHAPTERS) {
    if (from === 'drop') continue;
    const s = show(0), c = new Clock(138);
    play(s, c, from, 24, 24, null, function () { /* */ });
    let first = true, home = -1, last = 2;
    play(s, c, 'drop', 16, 16, from, function (st) {
      const x = at(s);
      if (first) {
        first = false;
        assert.deepEqual([x.point, x.big, x.fire, x.ash, x.storm, x.debris], [1, Math.fround(2.4), 1, 0, 0, 1], from);
        assert.deepEqual(drawn(s)['u.uP'], drawn(s)['u.uS'], from + ': no streak from where the sparks were before the drop');
      }
      assert.ok(x.point <= last, 'the burst only goes out');
      last = x.point;
      if (x.point === 0 && home < 0) home = st.beatsIn;
    });
    assert.ok(home > 1 && home < 1.4, from + ': out of the point after ' + home + ' beats');
  }
});

test('Particles: a cue into the middle of a drop does not burst: it glides', function () {
  const s = show(0), c = new Clock(138);
  play(s, c, 'breakdown', 24, 24, null, function () { /* */ });
  play(s, c, 'drop', 8, 16, 'breakdown', function () { assert.equal(at(s).point, 0); sound(s, 'drop from beat 6'); }, 6);
});

test('Particles: the wings beat on the bar, by the music\'s clock; when the bar jumps they catch up, never backwards', function () {
  const s = show(0), c = new Clock(138);
  const bar = function (): number { return ((Math.floor(c.beatPos) % 4) + c.beatPos - Math.floor(c.beatPos)) / 4; };
  const behind = function (): number { const e = bar() - at(s).bar; return e - Math.round(e); };
  play(s, c, 'peak', 24, 64, null, function () {
    assert.ok(Math.abs(behind()) < 1e-6);   // (the state is in single precision)
    const u = drawn(s), was = u['u.uP'][26];
    assert.ok(was <= at(s).bar && at(s).bar - was < 0.1, 'and a moment ago is just behind it, over the bar line too: ' + was + ' ' + at(s).bar);
  });
  c.beatPos += 2;                            // the deck jumps half a bar
  let last = at(s).bar;
  play(s, c, 'peak', 4, 64, 'peak', function () {
    let step = at(s).bar - last;
    if (step < 0) step += 1;
    assert.ok(step >= 0 && step < 0.03, 'the wing beat steps by ' + step + ' of a bar');
    last = at(s).bar;
  }, 24);
  assert.ok(Math.abs(behind()) < 1e-6, 'and is on the bar again');
});

/** A deck plays the chapter from beat `from` to `to` again and again (`len` long, a drop after it), as a DJ loops it. */
function loop(s: Show, c: Clock, ch: Chapter, len: number, from: number, to: number, times: number, each: (beatsIn: number, wrapped: boolean) => void): void {
  for (let i = 0; i < times; i++) {
    const t0 = c.beatPos;
    let first = true;
    while (first || c.beatPos - t0 < to - from) {
      const a = c.step(1 / 60, KICKLESS.indexOf(ch) >= 0);
      const beatsIn = Math.min(to, from + c.beatPos - t0);
      update(s, frame(a, { story: { chapter: ch, p: beatsIn / len, beatsIn, beatsLeft: len - beatsIn, toDrop: ch === 'build' ? len - beatsIn : null, drops: 1, vocal: 0, source: 'decks', entered: false, from: null } }));
      sound(s, ch + ' looped at ' + beatsIn);
      each(beatsIn, first && i > 0);
      first = false;
    }
  }
}

test('Particles: the last beats of a build looped eight times: the storm holds, and the breath before the drop is let out without a step', function () {
  for (const beats of [1, 2, 4, 16]) {
    const s = show(0), c = new Clock(138);
    play(s, c, 'build', 32 - beats, 32, null, function () { /* */ });
    let tight = at(s).tight, hush = at(s).hush;
    loop(s, c, 'build', 32, 32 - beats, 32, 8, function (beatsIn) {
      const x = at(s);
      assert.ok(x.tight >= tight - 1e-6, 'a loop of ' + beats + ' beats: the storm opens again, at ' + beatsIn);
      assert.ok(Math.abs(x.hush - hush) < 0.06, 'a loop of ' + beats + ' beats: the breath steps from ' + hush + ' to ' + x.hush);
      tight = x.tight; hush = x.hush;
    });
    // a jump back to the build's beginning is another thing: the storm opens again, gliding
    loop(s, c, 'build', 32, 0, 12, 1, function () { /* */ });
    assert.ok(at(s).tight < 0.5, 'back at its beginning');
  }
});

test('Particles: the drop\'s first beat looped bursts once', function () {
  const s = show(0), c = new Clock(138);
  play(s, c, 'build', 32, 32, null, function () { /* */ });
  let since = 0, was = c.beatPos;
  play(s, c, 'drop', 1, 16, 'build', function () { since += c.beatPos - was; was = c.beatPos; });
  loop(s, c, 'drop', 16, 0, 1, 8, function () {
    since += c.beatPos - was; was = c.beatPos;
    if (since > 1.4) assert.equal(at(s).point, 0, since + ' beats after the drop');
    assert.ok(at(s).big > 2.3 && at(s).fire === 1);
  });
});

test('Particles: a chapter that lasts for minutes goes somewhere: its beginning, its middle and its end are three pictures', function () {
  // what is seen to travel: the camera's place, and how much of the swarm, of the way out of the ash, of the phoenix, of the cooling
  const seen = function (s: Show): number[] { const x = at(s), p = s.p.camera.position; return [p.length() / 8, p.y / 4, x.fill, x.rise, x.rage, x.cool, x.tight, x.ash]; };
  for (const ch of ['intro', 'groove', 'breakdown', 'build', 'peak', 'outro'] as const) {
    for (const len of [160, null]) {         // by the map; and from the microphone, which knows no end
      if (len === null && (ch === 'build' || ch === 'intro' || ch === 'outro')) continue;
      const s = show(0), c = new Clock(140), at3: number[][] = [];
      play(s, c, ch, 156, len, null, function (st) { if (st.beatsIn >= [16, 80, 150][at3.length]) at3.push(seen(s)); });
      assert.equal(at3.length, 3);
      for (const [i, j] of [[0, 1], [1, 2], [0, 2]]) {
        const far = Math.max(...at3[i].map(function (v, k) { return Math.abs(v - at3[j][k]); }));
        // (from the microphone the end of a chapter is only neared: its last half goes less far)
        assert.ok(far > (len === null && i === 1 ? 0.1 : 0.2), ch + ' ' + (len || 'from the microphone') + ': its picture ' + i + ' and ' + j + ' are alike (' + far.toFixed(2) + ')');
      }
    }
  }
});

test('Particles: the same frame shows the same story to a scene that comes back unseen for a while as to a fresh one', function () {
  for (const from of CHAPTERS) {
    for (const to of CHAPTERS) {
      const back = show(0), cb = new Clock(138);
      play(back, cb, from, 20, 32, null, function () { /* */ });
      update(back, frame(cb.step(1 / 60, false), { story: Object.assign({}, STORY_AT_REST, { chapter: from, p: 0.7, beatsIn: 20 }), frame: 4000 }));
      const fresh = show(1), cf = new Clock(138);
      cf.time = cb.time += 6; cf.beatPos = cb.beatPos += 14;    // six seconds in which nobody drew it
      const st: Story = { chapter: to, p: 9 / 32, beatsIn: 9, beatsLeft: 23, toDrop: null, drops: 1, vocal: 0, source: 'decks', entered: true, from };
      for (const [s, c] of [[back, cb], [fresh, cf]] as Array<[Show, Clock]>) update(s, frame(c.step(1 / 60, false), { story: st, frame: 5000 }));
      assert.deepEqual(at(back), at(fresh), from + ', unseen, then ' + to);
    }
  }
});

test('Particles: a page that stood still for a second goes on where it was: nothing leaps, in any chapter', function () {
  for (const ch of CHAPTERS) {
    for (const at0 of [2.5, 5, 20]) {
      if (ch === 'drop' && at0 > 15) continue;
      const s = show(0), c = new Clock(138);
      let n = 0;
      const go = function (seconds: number, beatsIn: number, entered: boolean): void {
        const a = c.step(seconds, KICKLESS.indexOf(ch) >= 0);
        a.dt = Math.min(0.5, seconds);           // the page clamps a stall's dt, not its time
        update(s, frame(a, { frame: ++n, story: { chapter: ch, p: Math.min(1, beatsIn / 64), beatsIn, beatsLeft: 64 - beatsIn, toDrop: null, drops: 1, vocal: 0, source: 'decks', entered, from: null } }));
      };
      let b = 0;
      for (; b < at0; b += 138 / 3600) go(1 / 60, b, b === 0);
      const was = at(s), cam = s.p.camera.position.clone(), since = drawn(s)['u.uS'][11];
      go(1, b + 2.3, false);
      const is = at(s), what = ch + ', a stall at beat ' + at0;
      // (a second's worth of gliding at most: the quickest goes its whole way in three beats)
      for (const k of ['big', 'fire', 'ash', 'storm', 'tight', 'wings', 'fold', 'coal', 'rise', 'rage', 'cool', 'fill', 'debris'] as const) {
        assert.ok(Math.abs(is[k] - was[k]) <= 0.45, what + ': ' + k + ' leaps from ' + was[k] + ' to ' + is[k]);
      }
      if (ch === 'drop') assert.ok(drawn(s)['u.uS'][11] < since + 1.1, what + ': the drop is suddenly ' + drawn(s)['u.uS'][11] + ' s ago');
      assert.ok(s.p.camera.position.distanceTo(cam) < 2.2, what + ': the camera leaps ' + s.p.camera.position.distanceTo(cam).toFixed(1));
    }
  }
});

test('Particles: coming in on its intro the story gathers the logo, not the wind; in any other chapter the wind brings it', function () {
  for (const ch of CHAPTERS) {
    const s = show(0), c = new Clock(138);
    // as the page brings a show in after another: four beats of the hand-over with arrive at 0, then eight of its own
    const t0 = c.beatPos;
    let first = true, worst = 0;
    while (c.beatPos - t0 < 16) {
      const a = c.step(1 / 60, KICKLESS.indexOf(ch) >= 0), b = first ? 0 : c.beatPos - t0;
      const arrive = Math.max(0, Math.min(1, (b - 4) / 8));
      const st: Story = { chapter: ch, p: Math.min(1, b / 16), beatsIn: b, beatsLeft: 16 - b, toDrop: null, drops: 0, vocal: 0, source: 'microphone', entered: first, from: null };
      update(s, frame(a, Object.assign({ story: st }, arrive < 1 ? { arrive, moment: 'break' as Moment, own: true, moveBeats: 8 } : {})));
      sound(s, ch + ' coming in, beat ' + b);
      worst = Math.max(worst, move(s)[0]);
      first = false;
    }
    assert.equal(worst, ch === 'intro' ? 0 : 1, ch);
    assert.equal(move(s)[0], 0, ch);
  }
});

test('Particles: what streams towards the lens ends behind it, in every chapter: nothing goes out in the middle of the picture', function () {
  let farthest = 0;
  for (const ch of CHAPTERS) {
    const s = show(0), c = new Clock(140);
    play(s, c, ch, 256, 256, null, function () { farthest = Math.max(farthest, s.p.camera.position.z); }, 0, 1 / 30);
  }
  const src = fs.readFileSync('src/visualizer/scenes/particles.ts', 'utf8');
  // (the dust, the floor and the vortex: 'z = <near end> - mod(', or 'zz = ...')
  const ends = Array.from(src.matchAll(/float zz? = ([\w.${}()]+) - mod\(/g)).map(function (m) { return m[1]; });
  assert.equal(ends.length, 3, 'the streams: ' + ends);
  const near = /const NEAR_Z = (\d+);/.exec(src);
  for (const e of ends) {
    const z = e === 'NEAR_Z' ? Number(near && near[1]) : Number(e);
    assert.ok(z > farthest + 1, 'a stream ends at z ' + z + ', the lens goes as far back as ' + farthest.toFixed(1));
  }
});

test('Particles: the ash remembers the letters by the music\'s phrases, not by the chapter\'s own count', function () {
  // two breakdowns that begin at different places of the phrase remember on the same beats of the music
  const on = function (begin: number): string {
    const s = show(0), c = new Clock(140), beats: number[] = [];
    c.beatPos = begin + 0.01;
    let was = 0;
    play(s, c, 'breakdown', 200 - begin % 16, 240, null, function () { const m = at(s).memory; if (m > 0 && was === 0) beats.push(Math.round(c.beatPos)); was = m; });
    assert.ok(beats.length > 0, 'it remembers at all');
    return beats.filter(function (b) { return b > 128; }).join();
  };
  assert.equal(on(64), on(71));
});

test('Particles: nothing it lights or moves the camera by steps in one frame, but for a beat and the drop', function () {
  // the levels a step would be seen in, and how far each may go in a sixtieth of a second
  const LEVELS: Array<[string, number, number]> = [['card.uGlow', 0, 0.02], ['card.uFlame', 0, 0.05], ['bodyU.uBody', 0, 0.05], ['bodyU.uBody', 2, 0.05], ['orbU.uOrb', 0, 0.04], ['sky.uAir', 0, 0.04],
    ['sky.uAir', 1, 0.05], ['sky.uAir', 2, 0.04], ['sky.uShaft', 0, 0.03], ['u.uAperture', 0, 0.002], ['u.uFill', 0, 0.02], ['u.uRise', 0, 0.02], ['u.uRage', 0, 0.02], ['u.uStakes', 0, 0.02], ['birdU.uFlock', 0, 0.02]];
  const levels = function (s: Show): number[] {
    const d = drawn(s);
    d['birdU.uFlock'] = [(s.p as unknown as { birdU: { uFlock: { value: number } } }).birdU.uFlock.value];
    return LEVELS.map(function (l) { return d[l[0]][l[1]]; }).concat(s.p.camera.position.toArray(), [s.p.camera.fov / 10]);
  };
  for (const from of CHAPTERS) {
    for (const to of CHAPTERS) {
      if (to === 'drop' || to === from) continue;
      for (const cut of [1.5, 5, 8.5, 12]) {
      const s = show(0), c = new Clock(128);
      let was: number[] | null = null, beat = -1;
      for (let i = 0; i < 60 * 14; i++) {
        const b = i * 128 / 3600, ch = b < cut ? from : to, inside = b < cut ? b : b - cut;
        const a = c.step(1 / 60, KICKLESS.indexOf(ch) >= 0);
        a.beat = a.kick = 0; a.bass = 0.5; a.intensity = 0.8; a.onKick = false;      // a flat sound: what steps now steps by itself
        const exit = Math.max(0, Math.min(1, (b - 20) / 8));
        update(s, frame(a, { story: { chapter: ch, p: Math.min(1, inside / 16), beatsIn: inside, beatsLeft: null, toDrop: null, drops: 1, vocal: 0, source: 'decks', entered: i === 0 || (b >= cut && b - 128 / 3600 < cut), from: null },
          exit, moment: exit > 0 ? 'break' : null, own: exit > 0, moveBeats: exit > 0 ? 8 : 0 }));
        const now = levels(s);
        if (was && a.beatIndex === beat && !(from === 'drop' && b < 6)) {
          now.forEach(function (v, k) {
            const most = k < LEVELS.length ? LEVELS[k][2] : 0.16;
            assert.ok(Math.abs(v - was![k]) < most, from + ' to ' + to + ' at beat ' + cut + ', beat ' + b.toFixed(2) + ': ' + (k < LEVELS.length ? LEVELS[k][0] + '[' + LEVELS[k][1] + ']' : 'the camera (' + (k - LEVELS.length) + ')') + ' steps from ' + was![k] + ' to ' + v);
          });
        }
        was = now; beat = a.beatIndex;
      }
      }
    }
  }
});

test('Particles: its own exit works from every chapter: everything goes, and a change called off leaves the chapter as it was', function () {
  for (const ch of CHAPTERS) {
    const s = show(0), ref = show(1), cs = new Clock(138), cr = new Clock(138);
    play(s, cs, ch, 20, 32, null, function () { /* */ });
    play(ref, cr, ch, 20, 32, null, function () { /* */ });
    for (let i = 0; i <= 200; i++) {
      const exit = i <= 90 ? i / 90 : i <= 180 ? (180 - i) / 90 : 0;
      const st: Story = { chapter: ch, p: 0.7, beatsIn: 21 + i / 26, beatsLeft: 8, toDrop: null, drops: 1, vocal: 0, source: 'decks', entered: false, from: null };
      const breakdown = KICKLESS.indexOf(ch) >= 0;
      update(s, frame(cs.step(1 / 60, breakdown), { story: st, exit, moment: 'break', own: exit > 0, moveBeats: 8 }));
      update(ref, frame(cr.step(1 / 60, breakdown), { story: st }));
      sound(s, ch + ' exit ' + exit);
      if (i === 90) {
        const d = drawn(s);
        assert.equal(d['u.uS'][16], 1, ch);
        assert.deepEqual([d['cardMesh'][0], d['bodyMesh'][0], d['orbU.uOrb'][0], d['sky.uAir'][0], d['sky.uAir'][1], d['sky.uAir'][2]], [0, 0, 0, 0, 0, 0], ch + ': nothing of the logo is left');
      }
      if (i >= 180) assert.deepEqual(withoutTail(drawn(s)), withoutTail(drawn(ref)), ch + ' called off, frame ' + i);
    }
  }
});

// ---- Its own moves ----

test('Particles declares its own moves where it has one worth seeing', function () {
  const m = withRandom(lcg(1), function () { return new Particles(); }).moves!;
  assert.deepEqual(m.exit, { break: { own: 8, under: 'fade' }, phrase: { own: 3, under: 'fade' } });
  assert.deepEqual(m.arrive, { drop: { own: 1, under: 'cut' }, break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' } });
});

// Every way a frame says 'no own move of mine now': everything it drives is exactly that of the show simply playing.
const RESTS: Array<[string, Partial<Frame>]> = [
  ['a frame without the change fields (as before the engine)', { exit: undefined, arrive: undefined, moment: undefined, own: undefined, moveBeats: undefined } as unknown as Partial<Frame>],
  ['the set\'s hand-over playing over it as it leaves (not own)', { exit: 0.5, moment: 'phrase', own: false, moveBeats: 4 }],
  ['the set\'s hand-over playing over it as it comes in on a drop (not own)', { arrive: 0.3, moment: 'drop', own: false, moveBeats: 1 }],
  ['its own exit at its first frame (exit 0)', { exit: 0, moment: 'break', own: true, moveBeats: 8 }],
  ['its own drop entrance at its last frame (arrive 1)', { arrive: 1, moment: 'drop', own: true, moveBeats: 1 }],
  ['its own return entrance at its last frame (arrive 1)', { arrive: 1, moment: 'return', own: true, moveBeats: 3 }],
];
for (const [name, change] of RESTS) {
  test('Particles at rest, ' + name + ': exactly its usual picture', function () {
    const a = show(0), b = show(1);
    const ca = new Clock(128), cb = new Clock(128);
    for (let i = 0; i < 150; i++) {
      const breakdown = i >= 100;
      update(a, frame(ca.step(1 / 60, breakdown), {}));
      update(b, frame(cb.step(1 / 60, breakdown), change));
      assert.deepEqual(drawn(b), drawn(a), 'frame ' + i);
    }
    assert.deepEqual(move(a), [0, 0]);
  });
}

// A change that runs back (a breakdown called off, an entrance called off) leaves the show exactly where it would
// have been had it never moved: from the frame its value is home again everything but the streak's tail, and from
// 50 ms later everything, frame for frame.
const RUN_BACK: Array<[string, (v: number) => Partial<Frame>, number, boolean]> = [
  ['its exit at a breakdown, 0 to 0.6 and back', function (v) { return { exit: v, moment: 'break', own: true, moveBeats: 8 }; }, 0.6, true],
  ['its exit at a phrase, 0 to 0.6 and back', function (v) { return { exit: v, moment: 'phrase', own: true, moveBeats: 3 }; }, 0.6, false],
  ['its entrance at a breakdown, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'break', own: true, moveBeats: 8 }; }, 0.4, true],
  ['its entrance at a return, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'return', own: true, moveBeats: 3 }; }, 0.4, false],
  ['its entrance on a drop, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'drop', own: true, moveBeats: 1 }; }, 0.4, false],
];
for (const [name, change, peak, breakdown] of RUN_BACK) {
  test('Particles runs back cleanly: ' + name, function () {
    const entrance = 'arrive' in change(0);
    const still = show(0), moved = show(1);
    const cs = new Clock(128), cm = new Clock(128);
    const N = 60;
    let differed = false;
    for (let i = 0; i <= 2 * N + 40; i++) {
      // to the peak over N frames, back over N, then 40 frames at rest
      const v = i <= N ? peak * i / N : i <= 2 * N ? peak * (2 * N - i) / N : 0;
      // an exit runs back to exit 0; an entrance runs back to arrive 0 (then it is not shown), and drawn again
      // later it is simply playing: from then on both are the show that never moved
      const c = entrance ? (i <= 2 * N ? change(v) : {}) : change(v);
      update(still, frame(cs.step(1 / 60, breakdown), {}));
      update(moved, frame(cm.step(1 / 60, breakdown), c));
      const m = drawn(moved), s = drawn(still);
      if (i > 0 && i < 2 * N && JSON.stringify(m) !== JSON.stringify(s)) differed = true;
      if (entrance ? i > 2 * N : i >= 2 * N) assert.deepEqual(withoutTail(m), withoutTail(s), 'frame ' + i);
      if (i >= 2 * N + 6 || (!entrance && i === 0)) assert.deepEqual(m, s, 'frame ' + i);
    }
    assert.ok(differed, 'the move showed at all');
  });
}

// A whole own move at the tempos of a set, with frames of dt 0 and a stall: everything finite, the move's values in
// their bounds and on its side (the wind, or on a drop the burst), its end exactly the show's usual picture.
const BPMS = [120, 128, 140, 174];
const MOVES: Array<{ name: string; moment: Moment; side: 'exit' | 'arrive'; beats: number; breakdown: boolean }> = [
  { name: 'exit at a breakdown', moment: 'break', side: 'exit', beats: 8, breakdown: true },
  { name: 'exit at a phrase', moment: 'phrase', side: 'exit', beats: 3, breakdown: false },
  { name: 'entrance at a breakdown', moment: 'break', side: 'arrive', beats: 8, breakdown: true },
  { name: 'entrance at a return', moment: 'return', side: 'arrive', beats: 3, breakdown: false },
  { name: 'entrance on a drop', moment: 'drop', side: 'arrive', beats: 1, breakdown: false },
];
for (const bpm of BPMS) {
  for (const m of MOVES) {
    test('Particles, a whole ' + m.name + ' at ' + bpm + ' BPM (dt 0 and a stall in it): finite, bounded, ends at home', function () {
      const s = show(1), ref = show(0);
      const cs = new Clock(bpm), cr = new Clock(bpm);
      const spb = 60 / bpm;
      const frames = Math.ceil(m.beats * spb * 60) + 3;
      let step = 0, moved = 0, doneAt = -1;
      for (let i = 0; i <= frames + 40; i++) {
        // 60 frames a second, a frame of dt 0 every seventh, and a 0.4 s stall a third of the way in
        const dt = i % 7 === 3 ? 0 : i === Math.floor(frames / 3) ? 0.4 : 1 / 60;
        step += dt / spb;
        const v = Math.min(1, step / m.beats);
        const done = step >= m.beats;
        if (done && doneAt < 0) doneAt = i;
        const change: Partial<Frame> = done ? {} : m.side === 'exit'
          ? { exit: v, moment: m.moment, own: true, moveBeats: m.beats }
          : { arrive: v, moment: m.moment, own: true, moveBeats: m.beats };
        // a drop: the page's drop flash as the director's clock has it (1 on the kick, decaying)
        const flash = m.moment === 'drop' ? Math.exp(-cs.time / 0.7) : 0;
        update(s, frame(cs.step(dt, m.breakdown, flash), change));
        update(ref, frame(cr.step(dt, m.breakdown, flash), {}));
        const d = drawn(s);
        const bad = Object.keys(d).filter(function (k) { return d[k].some(function (n) { return !Number.isFinite(n); }); });
        assert.deepEqual(bad, [], 'frame ' + i);
        const [apart, point] = move(s);
        assert.ok(apart >= 0 && apart <= 1 && point >= 0 && point <= 1, 'move ' + move(s));
        // the wind, or on a drop the burst: never both
        assert.ok(m.moment === 'drop' ? apart === 0 : point === 0, 'side ' + move(s));
        if (apart > 0.5 || point > 0.5) moved++;
        assert.ok(d['card.uGlow'][0] >= 0 && d['sky.uShaft'][0] >= 0 && d['u.uAperture'][0] > 0 && d['u.uMaxStreak'][0] > 0, 'levels');
        const cam = s.p.camera.position;
        assert.ok(cam.length() < 30, 'camera ' + cam.toArray());
        if (done) assert.deepEqual(withoutTail(d), withoutTail(drawn(ref)), 'at home after the move, frame ' + i);
        if (done && i >= doneAt + 6) assert.deepEqual(d, drawn(ref), 'at home after the move and its streaks, frame ' + i);
      }
      assert.ok(moved > 0, 'the move showed at all');
    });
  }
}

test('Particles: brought in four beats into a drop, it still draws back and opens its wings, as the drop itself does', function () {
  const seen = function (start: number): { wide: number; camera: number } {
    const s = show(0), c = new Clock(138);
    let wide = -1, camera = 0;
    play(s, c, 'drop', 0.1, 16, start ? 'build' : null, function () { if (wide < 0) { wide = at(s).wings; camera = s.p.camera.position.z; } }, start);
    return { wide, camera };
  };
  const whole = show(1), c = new Clock(138), way: Array<{ b: number; wings: number; camera: number }> = [];
  play(whole, c, 'drop', 16, 16, null, function (st) { way.push({ b: st.beatsIn, wings: at(whole).wings, camera: whole.p.camera.position.z }); });
  for (const start of [4, 7]) {
    const it = seen(start), then = way.filter(function (w) { return w.b >= start; })[0], end = way[way.length - 1];
    assert.ok(Math.abs(it.wide - then.wings) < 0.05, 'at beat ' + start + ' its wings are ' + it.wide.toFixed(2) + ' open, the drop\'s ' + then.wings.toFixed(2) + ' (at its end ' + end.wings.toFixed(2) + ')');
  }
});
