// Shaderlamp, Letters and Lattice let the logo go from time to time: a valve closes over it, a wall of slabs rises before
// it, the camera leaves it behind, a crystal, a flock or a swell of small logos covers it. On the decks, through the page's
// own deck code: whatever does it comes and goes over beats, as the track plays on through every change of chapter and
// after a hot cue on to any chapter's first beat, from the moment the logo is gone as from any other. Only a drop cuts.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AT_REST, Frame, Scene } from '../src/visualizer/scene';
import { Lattice } from '../src/visualizer/scenes/lattice';
import { Letters } from '../src/visualizer/scenes/letters';
import { Shaderlamp } from '../src/visualizer/scenes/shaderlamp';
import './scenes'; // (a page for the pictures the scenes draw of the logo)
import { BASE, BEAT, Cdj, MAP, ms, named, Rig } from './cdj';
import { madeUp } from './made-up-tracks';
import { buildMap } from '../src/visualizer/story/map';

const colors = (): Frame['colors'] => ({ a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.2, 0.6, 1), c: new THREE.Color(0.05, 0.1, 0.4) });
type Look = Record<string, number>;
const uni = (s: unknown, group: string, name: string): any => (s as Record<string, Record<string, THREE.IUniform>>)[group][name].value;

/** How far the camera has turned, and gone, since the scene began: added up frame by frame. And how far off its line the word is (radians). */
const ways = new WeakMap<object, { p: THREE.Vector3; f: THREE.Vector3; turned: number; went: number }>();
function camera(s: Scene): Look {
  const c = s.camera, f = new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion), k = ways.get(s) || { p: c.position.clone(), f: f.clone(), turned: 0, went: 0 };
  k.turned += f.angleTo(k.f); k.went += c.position.distanceTo(k.p);
  k.p.copy(c.position); k.f.copy(f);
  ways.set(s, k);
  return { turned: k.turned, went: k.went, off: f.angleTo(c.position.clone().negate()) };
}
/** How wide the hole of Shaderlamp's valve is, against the frame at its place or the tube it hangs in (1: nothing of the leaves is in the picture). */
function hole(s: any): number {
  const V = s.uValve.value as THREE.Vector4, high = V.x / (s.uFocal.value as number), wide = high * 16 / 9;
  return V.z > 0 ? Math.max(0, Math.min(1, V.y / Math.min(0.866 * wide + 0.5 * high, 1.2 * s.uBody.value.x))) : 1;
}
/** What hides the big logo of Lattice: how much of its letters small ones cover; and, added up frame by frame, how much of them came or went by growing and shrinking alone, and the farthest any flew. */
const sums = new WeakMap<object, { size: Float32Array; pos: Float32Array; grown: number; gone: number }>();
function hides(s: Lattice): Look {
  const c = s.camera, v = new THREE.Vector3(), R = c.position.length(), H = uni(s, 'u', 'uHero').x as number, k = sums.get(s) || { size: s.size.slice(), pos: s.pos.slice(), grown: 0, gone: 0 };
  c.updateMatrixWorld(true);
  const m = c.matrixWorldInverse;
  let hidden = 0, grown = 0, gone = 0;
  for (let i = 0, o = 0; i < s.size.length; i++, o += 3) {
    // (the outro's rows come round by two: a seat then stands where the one two rows on stood, and is compared with that)
    const off = (q: number): number => q * 3 < k.pos.length ? Math.hypot(s.pos[o] - k.pos[q * 3], s.pos[o + 1] - k.pos[q * 3 + 1], s.pos[o + 2] - k.pos[q * 3 + 2]) : 1e9;
    const was = off(i) > 3 && off(i + 4 * 61) < 1 ? i + 4 * 61 : i, a = s.size[i], b = k.size[was];
    if (a < 0.02 && b < 0.02) continue;
    v.set(s.pos[o], s.pos[o + 1], s.pos[o + 2]).applyMatrix4(m);
    const f = -R / v.z, w = a * 1.4 * f;
    if (v.z > -1 || v.z < 1 - R || Math.abs(v.x * f) > H + w || Math.abs(v.y * f) > H * 0.25 + w * 0.25) continue;
    hidden += Math.min(1, w * w / (H * H));
    const w0 = b * 1.4 * f; grown += Math.abs(Math.min(1, w * w / (H * H)) - Math.min(1, w0 * w0 / (H * H)));
    if (a > 0.25 && b > 0.25) gone = Math.max(gone, off(was));
  }
  k.size.set(s.size); k.pos.set(s.pos); k.grown += grown; k.gone += gone;
  sums.set(s, k);
  return { hidden: Math.min(1, hidden), grown: k.grown, gone: k.gone };
}

/** After a cue the small logos of Lattice rush past us to their new places: then as much of them may come and go in a frame as before any hid the big one. */
const RUSH = 1.05;
/** [the scene, what tells how far the logo is hidden or away, the most each may move in a frame of 17 ms, is it hidden?] */
const SCENES: Array<[string, () => Scene, (s: any) => Look, Look, (l: Look) => boolean]> = [
  ['Shaderlamp', () => new Shaderlamp(), (s) => ({ hole: hole(s) }), { hole: 0.06 }, (l) => l.hole < 0.05],
  ['Letters', () => new Letters(), (s) => Object.assign({ wall: uni(s, 'slabU', 'uRise') }, camera(s)), { wall: 0.05, turned: 0.12, went: 3, off: 9 }, (l) => l.wall > 0.9 || l.off > 0.75],
  ['Lattice', () => new Lattice(), hides, { hidden: 9, grown: 0.45, gone: 7 }, (l) => l.hidden > 0.7],
];

for (const [name, make, look, most, away] of SCENES) {
  test(name + ' on the decks: what hides the logo comes and goes over beats, at every change of chapter and after a hot cue on to any chapter', function () {
    const top: Look = {}, wrong: string[] = [], seen = { hidden: 0, clear: 0 };
    /**
     * Plays from the track's beat `from`: seven and a half beats bring the scene there (every third frame does for them), then every frame is
     * looked at: half a beat more, the cue to `to` if there is one, and so many beats on.
     */
    const play = (from: number, beats: number, to?: number): void => {
      const rig = new Rig(), deck = new Cdj(1), s = make();
      const r = Math.random; Math.random = () => 0.3;
      try { s.enter(); s.resize(1920, 1080); } finally { Math.random = r; }
      rig.send({ t: 'track', deck: 1, analysis: named('A') });
      deck.ms = ms(Math.max(0, from)); deck.playing = deck.onAir = true;
      rig.cdjs.push(deck);
      let was: Look | null = null, watch = false, chapter = '', cut = 0, first = true, n = 0, missed = 0;
      rig.each = function () {
        const a = rig.a, st = rig.director.cur.clock.story;
        if (!watch && !first && ++n % 3) { missed += a.dt; return; }
        s.update(Object.assign({ audio: a, t: rig.t, beats: a.beatPos, travel: a.beatPos * 0.9, dt: a.dt + missed, colors: colors(), variant: Math.floor((a.beatIndex + a.beatPhase) / 16), story: first ? Object.assign({}, st, { entered: true, from: null }) : st }, AT_REST) as Frame);
        first = false; missed = 0;
        if (!watch) return;
        const now = look(s);
        if (st.chapter !== chapter) { if (st.chapter === 'drop') cut = rig.t + 0.6; chapter = st.chapter; }
        if (away(now)) seen.hidden++; else seen.clear++;
        if (was && rig.t > cut) for (const k of Object.keys(now)) {
          top[k] = Math.max(top[k] || 0, Math.abs(now[k] - was[k]));
          if (Math.abs(now[k] - was[k]) > (k === 'grown' && to !== undefined ? RUSH : most[k])) wrong.push((to === undefined ? 'played on' : 'cued from beat ' + from + ' to ' + to) + ', ' + st.chapter + ' beat ' + st.beatsIn.toFixed(1) + ': ' + k + ' goes from ' + was[k].toFixed(3) + ' to ' + now[k].toFixed(3) + ' in one frame');
        }
        was = now;
      };
      rig.run(7.5 * BEAT / 1000);
      watch = true;
      rig.run(0.5 * BEAT / 1000);
      if (to !== undefined) deck.ms = ms(to);
      rig.run(beats * BEAT / 1000);
    };
    const at = MAP.chapters.map((c) => c.fromBeat);
    for (const b of at) if (b > 0) play(b - 20, 28);
    // on through a peak, where a wall, a valve and a flock come and go; and out of it as the wall stands
    const peak = MAP.chapters.find((c) => c.chapter === 'peak')!.fromBeat;
    play(peak + 14, 36);
    play(peak + 21, 9, at[0]);
    // out of every place where the logo is hidden or on its way, on to every kind of chapter
    const from: number[] = [], once = MAP.chapters.filter((c, i, all) => all.findIndex((x) => x.chapter === c.chapter) === i);
    once.forEach(function (c) { const len = (at[at.indexOf(c.fromBeat) + 1] || c.fromBeat + 48) - c.fromBeat; for (const x of [0.2, 0.5, 0.85]) from.push(c.fromBeat + Math.round(len * x)); });
    from.forEach(function (b, i) { play(b - 8, 9, once[i % once.length].fromBeat); });
    assert.deepEqual(wrong.slice(0, 8), [], wrong.length + ' steps, the largest ' + JSON.stringify(top));
    assert.ok(seen.hidden > 60 && seen.clear > seen.hidden, 'the logo was gone in ' + seen.hidden + ' frames, there in ' + seen.clear + ', the largest steps ' + JSON.stringify(top));
  });
}

// A groove and a peak that are long, on cdj.ts's own grid (its player looks its beats up there)
const LONG = madeUp([['drums', 8], ['full', 36], ['pads', 4], ['rise', 8], ['full', 32], ['drums', 8]], { bpm: BASE.bpm, firstMs: BASE.beats[0].ms, phrases: [['Intro', 8], ['Chorus', 36], ['Down', 4], ['Up', 8], ['Chorus', 32], ['Outro', 8]] });
const LONG_MAP = buildMap(LONG).chapters;
// A long breakdown and a long outro, on the same grid
const SLOW = madeUp([['drums', 8], ['full', 8], ['pads', 24], ['rise', 8], ['full', 16], ['drums', 20]], { bpm: BASE.bpm, firstMs: BASE.beats[0].ms, phrases: [['Intro', 8], ['Chorus', 8], ['Down', 24], ['Up', 8], ['Chorus', 16], ['Outro', 20]] });
const SLOW_MAP = buildMap(SLOW).chapters;
/** [the scene, the chapter, the DJ cues from this beat of it back to its first, the logo is next away from beat, to beat (of the track's own count)] */
const CUED: Array<[string, string, number, number, number]> = [
  ['Shaderlamp', 'groove', 34, 42, 47], ['Shaderlamp', 'peak', 26, 42, 47],
  ['Letters', 'groove', 34, 81, 86], ['Letters', 'peak', 26, 25, 30],
  ['Lattice', 'groove', 34, 23, 29], ['Lattice', 'peak', 26, 32, 42],
];
for (const [name, chapter, cue, from, to] of CUED) {
  test(name + ', a hot cue from beat ' + cue + ' of a long ' + chapter + ' back to its first: the logo goes next where the track\'s own count says, and nothing of it steps', function () {
    const [, make, look, most, away] = SCENES.find((s) => s[0] === name)!, c = LONG_MAP.find((x) => x.chapter === chapter)!, first = Math.round(c.fromBeat), runUp = chapter === 'groove' ? 24 : 12;
    assert.ok(c.toBeat - c.fromBeat > 90, 'the ' + chapter + ' is long: ' + JSON.stringify(LONG_MAP.map((x) => [x.chapter, x.fromBeat, x.toBeat])));
    const rig = new Rig(), deck = new Cdj(1), s = make(), dice = Math.random;
    Math.random = () => 0.3;
    try { s.enter(); s.resize(1920, 1080); } finally { Math.random = dice; }
    deck.load(LONG, 0.05, ms(first + cue - runUp), true); deck.onAir = true;   // (a scene that comes in within a groove has 16 beats of intro of its own first)
    rig.cdjs.push(deck);
    let was: Look | null = null, gone = NaN, back = NaN, cued = false, begun = true;
    const wrong: string[] = [];
    rig.each = function () {
      const a = rig.a, st = rig.director.cur.clock.story;
      s.update(Object.assign({ audio: a, t: rig.t, beats: a.beatPos, travel: a.beatPos * 0.9, dt: a.dt, colors: colors(), variant: Math.floor((a.beatIndex + a.beatPhase) / 16), story: begun ? Object.assign({}, st, { entered: true, from: null }) : st }, AT_REST) as Frame);
      begun = false;
      const now = look(s);
      if (cued) {
        if (was) for (const k of Object.keys(now)) if (Math.abs(now[k] - was[k]) > (k === 'grown' ? RUSH : most[k])) wrong.push(st.chapter + ' beat ' + st.beatsIn.toFixed(1) + ': ' + k + ' goes from ' + was[k].toFixed(3) + ' to ' + now[k].toFixed(3));
        // (what the cue found on its way is over by then)
        if (st.beatsIn > Math.min(12, from - 6) && st.beatsIn < to + 30) { if (away(now)) { if (!(gone > 0)) gone = st.beatsIn; } else if (gone > 0 && !(back > 0)) back = st.beatsIn; }
      }
      was = now;
    };
    rig.run(runUp * BEAT / 1000);
    assert.ok(rig.lead && rig.director.cur.clock.story.chapter === chapter && Math.abs(rig.director.cur.clock.story.beatsIn - cue) < 1.5, 'the deck leads, and has come to the cue: ' + JSON.stringify(rig.director.cur.clock.story));
    cued = true;
    deck.ms = ms(first);
    rig.run((to + 24) * BEAT / 1000);
    assert.ok(gone >= from && gone <= to, 'the logo is away from beat ' + gone.toFixed(1) + ' of the ' + chapter + ', and not between ' + from + ' and ' + to);
    assert.ok(back > gone, 'and it comes back: ' + back.toFixed(1));
    assert.deepEqual(wrong.slice(0, 6), []);
  });
}

/** Every frame of the scene as the page shows it: what steps farther than it may, and the stretches (beats in the chapter) in which the logo is away. */
function watched(name: string, more: (s: any) => Look = () => ({}), most2: Look = {}): { rig: Rig; go: (from: () => boolean) => void; wrong: string[]; gone: Array<{ chapter: string; from: number; to: number }> } {
  const [, make, look1, most1, away] = SCENES.find((s) => s[0] === name)!, rig = new Rig(), s = make(), dice = Math.random;
  const look = (q: Scene): Look => Object.assign({}, look1(q), more(q)), most = Object.assign({}, most1, most2);
  Math.random = () => 0.3;
  try { s.enter(); s.resize(1920, 1080); } finally { Math.random = dice; }
  const out = { rig, go: (f: () => boolean): void => { on = f; }, wrong: [] as string[], gone: [] as Array<{ chapter: string; from: number; to: number }> };
  let on = (): boolean => true, was: Look | null = null, begun = true, last = '', cut = 0;
  rig.each = function () {
    const a = rig.a, st = rig.director.cur.clock.story;
    s.update(Object.assign({ audio: a, t: rig.t, beats: a.beatPos, travel: a.beatPos * 0.9, dt: a.dt, colors: colors(), variant: Math.floor((a.beatIndex + a.beatPhase) / 16), story: begun ? Object.assign({}, st, { entered: true, from: null }) : st }, AT_REST) as Frame);
    begun = false;
    const now = look(s);
    if (st.chapter !== last) { if (st.chapter === 'drop') cut = rig.t + 0.6; last = st.chapter; }
    if (on()) {
      if (was && rig.t > cut) for (const k of Object.keys(now)) if (Math.abs(now[k] - was[k]) > (k === 'grown' ? RUSH : most[k])) out.wrong.push(st.chapter + ' beat ' + st.beatsIn.toFixed(1) + ': ' + k + ' goes from ' + was[k].toFixed(3) + ' to ' + now[k].toFixed(3));
      const g = out.gone[out.gone.length - 1];
      if (away(now)) { if (g && g.chapter === st.chapter && Math.abs(st.beatsIn - g.to) < 3) g.to = st.beatsIn; else out.gone.push({ chapter: st.chapter, from: st.beatsIn, to: st.beatsIn }); }
    }
    was = now;
  };
  return out;
}

/**
 * [the scene, the chapter, a cue eight beats back from this beat of it, the logo next begins to be away from beat, to beat]
 * (Lattice's door that is on its way as the cue comes goes its way to the end; its crystal that has opened stays open: 0, 0.)
 */
const SHORT: Array<[string, string, number, number, number, number?]> = [
  ['Shaderlamp', 'peak', 46, 42, 46], ['Letters', 'groove', 90, 80, 88], ['Letters', 'peak', 30, 25, 30], ['Lattice', 'groove', 28, 18, 30], ['Lattice', 'peak', 26, 33, 47], ['Lattice', 'breakdown', 14, 0, 0],
  // (and by so many beats, where that is another number)
  ['Lattice', 'groove', 20, 23, 30], ['Lattice', 'groove', 70, 86, 94, 8], ['Lattice', 'outro', 27, 53, 60, 16], ['Lattice', 'outro', 10, 26, 32, 16], ['Shaderlamp', 'peak', 22, 42, 46, 16], ['Letters', 'peak', 66, 88, 94, 16],
];
for (const [name, chapter, cue, from, to, by = -8] of SHORT) {
  test(name + ', a hot cue of ' + (by < 0 ? 'eight beats back' : by + ' beats forward') + ' from beat ' + cue + ' of ' + (chapter === 'outro' ? 'an ' : 'a ') + chapter + ': nothing of the logo or of what hides it is switched, and it goes when the track\'s own count says', function () {
    const slow = chapter === 'outro', w = watched(name), deck = new Cdj(1), first = Math.round((slow ? SLOW_MAP : LONG_MAP).find((x) => x.chapter === chapter)!.fromBeat);
    let cued = false;
    w.go(() => cued);
    deck.load(slow ? SLOW : LONG, 0.05, ms(first + cue - 24), true); deck.onAir = true;
    w.rig.cdjs.push(deck);
    w.rig.run(24 * BEAT / 1000);
    assert.ok(w.rig.lead && w.rig.director.cur.clock.story.chapter === chapter && Math.abs(w.rig.director.cur.clock.story.beatsIn - cue) < 1.5, 'at the cue: ' + JSON.stringify(w.rig.director.cur.clock.story));
    cued = true;
    deck.ms = ms(first + cue + by);
    w.rig.run(Math.max(24, to - cue - by + 8) * BEAT / 1000);
    assert.deepEqual(w.wrong.slice(0, 6), []);
    // (neither the frame before the page has heard the cue, nor what was still away as it came)
    const early = w.gone.filter((g) => g.from > cue - 7 && g.from < from - 0.5 && Math.abs(g.from - cue) > 0.6);
    if (to) assert.ok(early.length === 0 && w.gone.some((g) => g.from >= from && g.from <= to), 'the logo is next away from a beat between ' + from + ' and ' + to + ': ' + JSON.stringify(w.gone));
  });
}

for (const name of ['Shaderlamp', 'Letters', 'Lattice']) {
  test(name + ' by the microphone, which knows no chapter\'s length: a groove of 150 beats, a breakdown of 90: the logo goes over beats and comes back, nothing is switched', function () {
    const w = watched(name), ear = w.rig.ear;
    Object.assign(ear, { micState: 'live', hasSignal: true, locked: true, confidence: 1, level: 0.5 });
    w.rig.run(166 * BEAT / 1000);
    assert.equal(w.rig.director.cur.clock.story.source, 'microphone');
    assert.equal(w.rig.director.cur.clock.story.chapter, 'groove');
    ear.breakdown = true;
    w.rig.run(90 * BEAT / 1000);
    assert.equal(w.rig.director.cur.clock.story.chapter, 'breakdown');
    assert.deepEqual(w.wrong.slice(0, 6), []);
    assert.ok(w.gone.some((g) => g.chapter === 'groove'), 'in the groove: ' + JSON.stringify(w.gone));
    assert.ok(name === 'Letters' || w.gone.some((g) => g.chapter === 'breakdown' && g.to < 80), 'and in the breakdown, and it is back: ' + JSON.stringify(w.gone));
  });
}

/** What else is seen to jump where a scene's count is set anew: the camera and the sun of Lattice, the swallow that runs through Shaderlamp; and the most each may change in a frame. */
const ELSE: Record<string, [(s: any) => Look, Look]> = {
  Shaderlamp: [(s) => ({ swallow: s.uWave.value.x, 'its light': s.uWave.value.z }), { swallow: 0.03, 'its light': 0.1 }],
  Letters: [() => ({}), {}],
  Lattice: [(s) => ({ went: camera(s).went, turned: camera(s).turned, sun: uni(s, 'u', 'uSun').y, glow: uni(s, 'u', 'uGlow').z }), { went: 0.6, turned: 0.03, sun: 0.012, glow: 0.12 }],
};
/** [the scene, a cue forward from this beat of the chapter, by so many]: from just before and from inside whatever hides the logo there */
const FORWARD: Array<[string, string, number, number]> = [
  ['Shaderlamp', 'groove', 34, 8], ['Shaderlamp', 'peak', 45, 8], ['Shaderlamp', 'breakdown', 28, 16], ['Shaderlamp', 'breakdown', 46, 16], ['Shaderlamp', 'outro', 40, 16],
  ['Letters', 'groove', 74, 16], ['Letters', 'groove', 88, 8], ['Letters', 'peak', 20, 8], ['Letters', 'peak', 29, 8], ['Letters', 'outro', 24, 16], ['Letters', 'outro', 38, 16],
  ['Lattice', 'groove', 20, 8], ['Lattice', 'groove', 28, 8], ['Lattice', 'peak', 24, 16], ['Lattice', 'peak', 40, 16], ['Lattice', 'breakdown', 14, 16], ['Lattice', 'breakdown', 26, 16], ['Lattice', 'outro', 10, 16], ['Lattice', 'outro', 27, 16],
];
for (const name of ['Shaderlamp', 'Letters', 'Lattice']) {
  test(name + ', a hot cue forward by 8 or 16 beats inside a chapter, from before and from inside what hides the logo: nothing jumps in a frame after it', function () {
    const wrong: string[] = [];
    for (const [, chapter, at, by] of FORWARD.filter((r) => r[0] === name)) {
      const slow = chapter === 'breakdown' || chapter === 'outro', up = chapter === 'groove' ? 24 : 12, first = Math.round((slow ? SLOW_MAP : LONG_MAP).find((x) => x.chapter === chapter)!.fromBeat);
      const w = watched(name, ELSE[name][0], ELSE[name][1]), deck = new Cdj(1);
      let cued = false;
      w.go(() => cued);
      deck.load(slow ? SLOW : LONG, 0.05, ms(first + at - up), true); deck.onAir = true;
      w.rig.cdjs.push(deck);
      w.rig.run(up * BEAT / 1000);
      const st = w.rig.director.cur.clock.story;
      assert.ok(w.rig.lead && st.chapter === chapter && Math.abs(st.beatsIn - at) < 1.5, 'at the cue: ' + JSON.stringify(st));
      cued = true;
      deck.ms = ms(first + at + by);
      w.rig.run(10 * BEAT / 1000);
      for (const x of w.wrong.slice(0, 3)) wrong.push(chapter + ' ' + at + ' + ' + by + ': ' + x);
    }
    assert.deepEqual(wrong, []);
  });
}
