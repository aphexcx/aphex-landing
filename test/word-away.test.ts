// The logo as a part of the scene (Horizon, Galaxy, Black Hole): now and then something of the scene covers the word or
// takes it away, on the story's own beats, and it is there again before the chapter is over. Here on the decks (cdj.ts: a
// player's packets, Decks, the Director), on a made-up track with a long breakdown and a long peak:
// - played through, in the chapters that say so, the word is wholly gone for some bars and wholly back at the end;
// - nothing that covers it, and nothing of the word itself, steps from one frame to the next: neither as the track simply
//   plays, nor after ONE hot cue from the middle of such a moment onto a chapter's first beat. Only a drop may throw it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Frame, Scene } from '../src/visualizer/scene';
import { Chapter } from '../src/visualizer/story';
import { buildMap } from '../src/visualizer/story/map';
import { Hole } from '../src/visualizer/scenes/black-hole';
import { Galaxy } from '../src/visualizer/scenes/galaxy';
import { horizon } from '../src/visualizer/scenes/horizon';
import { BASE, BEAT, Cdj, ms, Rig } from './cdj';
import { madeUp } from './made-up-tracks';

// on cdj.ts's own grid: its beats are where that player looks for them
const TRACK = madeUp([['drums', 8], ['pads', 24], ['rise', 8], ['full', 36], ['drums', 8]], { bpm: BASE.bpm, firstMs: BASE.beats[0].ms, phrases: [['Intro', 8], ['Down', 24], ['Up', 8], ['Chorus', 36], ['Outro', 8]] });
const CH = buildMap(TRACK).chapters;
const place = function (c: Chapter): { from: number; to: number } { const x = CH.find(function (q) { return q.chapter === c; })!; return { from: Math.round(x.fromBeat), to: Math.round(x.toBeat) }; };

/** What is seen of the word: is it wholly away, wholly there; and every number that places it or what covers it, with the most it may change in a frame. */
interface Seen { away: boolean; there: boolean; steps: { [what: string]: [value: number, most: number] } }
interface Show { name: string; make: () => Scene; see: (s: Scene) => Seen }
type Uniforms = { [k: string]: { value: unknown } };
const v4 = function (u: Uniforms, k: string): THREE.Vector4 { return u[k].value as THREE.Vector4; };
const num = function (u: Uniforms, k: string): number { return u[k] ? u[k].value as number : 0; };

const SHOWS: Show[] = [
  { name: 'Horizon', make: horizon, see: function (s) {
    const u = (s as unknown as { u: Uniforms }).u, cam = v4(u, 'uCam'), foc = v4(u, 'uCam2').y, far = 150 / v4(u, 'uMon').x, lift = num(u, 'uLift'), bank = num(u, 'uBank');
    // its top, its foot: 36 and 0 over the ground, in pixels of 1080 under or over the picture's middle
    const at = function (y: number): number { return 1080 * foc * Math.tan(Math.atan((y - cam.x) / far) - cam.w); };
    const top = at(36);
    return { away: bank > 0.95 || lift <= -36 || top < -540, there: bank < 0.02 && lift > -0.5 && at(16) > -540,
      steps: { 'the cloud before it': [bank, 0.02], 'how deep it stands in the ground': [lift / 40, 0.03], 'its place in the picture': [top, 16] } };
  } },
  { name: 'Galaxy', make: function () { return new Galaxy(); }, see: function (s) {
    const g = s as unknown as { u: Uniforms; lv: { [k: string]: number }; logo: THREE.Mesh }, cam = s.camera as THREE.PerspectiveCamera, u = g.u, ro = cam.position, moon = u.uMoonC.value as THREE.Vector3;
    const size = g.logo.scale.x, shown = [-1, 0, 1].reduce(function (n, x) {
      return n + [-1, 1].filter(function (y) { // is this point of the word before the moon's ball, or beside it?
        const p = new THREE.Vector3(9.6 * x, 2.4 * y, 0).applyMatrix4(g.logo.matrixWorld), d = p.sub(ro).normalize(), o = ro.clone().sub(moon), b = o.dot(d);
        return !(g.lv.moon > 0.5 && b < 0 && b * b > o.lengthSq() - 22 * 22);
      }).length;
    }, 0);
    const at = new THREE.Vector3().setFromMatrixPosition(g.logo.matrixWorld).project(cam);
    return { away: shown === 0 || size < 0.12, there: shown === 6 && size > 0.4,
      steps: { 'how wide it is': [20 * size * 540 / (ro.length() * Math.tan(cam.fov * Math.PI / 360)), 36 + 120 * g.lv.blaze], 'how far the heart has set': [g.lv.set || 0, 0.03], 'its height in the picture': [540 * at.y, 16], 'its place across the picture': [960 * at.x, 24] } };
  } },
  { name: 'Black Hole', make: function () { const h = new Hole(); return Object.assign(h, { story: { drop: 'own' }, enter() { /* */ }, resize() { /* */ } }) as unknown as Scene; }, see: function (s) {
    const u = (s as unknown as { u: Uniforms }).u, veil = num(u, 'uVeil'), glow = num(u, 'uSignGlow'), at = v4(u, 'uCrown');
    return { away: veil > 0.95 || glow < 0.02, there: veil < 0.02 && glow > 0.3 && at.z < 0.8,
      steps: { 'the gas before it': [veil, 0.03], 'its light': [glow, 0.06], 'how far round the hole it lies': [Math.log(at.z), 0.07], 'how high its letters are': [at.y / at.w, 0.02], 'how far off the ring it stands': [at.x / at.w, 0.03] } };
  } },
];

/** The page plays the track from beat `from`; at beat `cue[0]` the DJ hits a hot cue at beat `cue[1]`; it plays on to `to`. */
function watch(show: Show, from: number, to: number, cue: [number, number] | null, each: (at: Seen, c: Chapter, beatsIn: number) => void): string[] {
  const dice = Math.random; Math.random = function () { return 0.3; };
  let s: Scene;
  try { s = show.make(); s.resize(1920, 1080); s.enter(); } finally { Math.random = dice; }
  const rig = new Rig({}, [show.name]), deck = new Cdj(1), wrong: { [k: string]: string } = {};
  (rig.director.cur.scene as unknown as { story: unknown }).story = s.story;
  deck.load(TRACK, 0.05, ms(from), true); deck.onAir = deck.master = true; rig.cdjs.push(deck);
  let was: Seen | null = null, thrown = Infinity, last: Chapter | null = null, cued = cue === null, n = 0;
  rig.each = function () {
    if (!rig.lead) return;
    const f = rig.director.cur.frame as Frame, st = f.story, now = (s.update(f), show.see(s));
    // the first frames on the page, before the decks have told where the track is; a drop's first two beats
    if (st.chapter === 'drop' && last !== 'drop') thrown = 0;
    last = st.chapter;
    thrown += 0.017 * 1000 / BEAT;
    if (was && n++ > 60 && thrown > 2) for (const k in now.steps) {
      const d = Math.abs(now.steps[k][0] - was.steps[k][0]);
      if (!(d <= now.steps[k][1]) && !wrong[k]) wrong[k] = k + ' steps by ' + d.toFixed(3) + ' in a frame (' + st.chapter + ', beat ' + st.beatsIn.toFixed(1) + ')';
    }
    was = now;
    each(now, st.chapter, st.beatsIn);
    if (!cued && (deck.ms - BASE.beats[0].ms) / BEAT >= cue![0]) { deck.ms = ms(cue![1]); cued = true; }
  };
  rig.run((cue ? cue[0] - from + to - cue[1] : to - from) * BEAT / 1000);
  assert.ok(cued && n > 200, 'it was played: ' + n + ' frames');
  return Object.keys(wrong).map(function (k) { return wrong[k]; });
}

test('the made-up track of these tests has the chapters they are about', function () {
  assert.deepEqual(CH.map(function (c) { return c.chapter; }), ['intro', 'breakdown', 'build', 'drop', 'peak', 'outro']);
  assert.ok(place('breakdown').to - place('breakdown').from >= 90 && place('peak').to - place('peak').from >= 120);
});

/** Where the word goes, how many beats it is wholly away at the least and at the most, and whether the chapter gives it back itself (else the next one does: a build's word is the drop's). */
const MOMENTS: Array<[show: string, c: Chapter, least: number, most: number, back: boolean]> = [
  ['Horizon', 'breakdown', 12, 36, true], ['Horizon', 'build', 6, 16, false],
  ['Galaxy', 'breakdown', 12, 32, true], ['Galaxy', 'peak', 10, 24, true],
  ['Black Hole', 'breakdown', 12, 36, true], ['Black Hole', 'peak', 12, 28, true],
];
for (const [name, c, least, most, back] of MOMENTS) test(name + ', on the decks: in the ' + c + ' the word goes wholly away and ' + (back ? 'comes back' : 'the drop brings it back') + ', and nothing steps on the way', function () {
  const show = SHOWS.find(function (q) { return q.name === name; })!, p = place(c), beat = 0.017 * 1000 / BEAT;
  let away = 0, before = false, end = false, drop = false;
  const wrong = watch(show, p.from - 6, p.to + 5, null, function (at, ch, inn) {
    if (ch === c) { if (inn < 8) { if (at.there) before = true; } else if (at.away) away += beat; if (inn > p.to - p.from - 3) end = at.there; } else if (away && at.there) drop = true;
  });
  assert.deepEqual(wrong, []);
  assert.ok(before, 'it stands there first');
  assert.ok(away >= least && away <= most, 'it is wholly away for ' + away.toFixed(1) + ' beats, meant: ' + least + ' to ' + most);
  if (back) assert.ok(end, 'it stands there again as the chapter ends');
  else assert.ok(!end && (drop || name === 'Horizon'), 'it stays away to the end');
});

const B = place('breakdown'), U = place('build'), D = place('drop'), P = place('peak'), O = place('outro');
/** From inside a moment without the word (or on its way) onto the first beat of a chapter. */
const CUES: Array<[what: string, at: number, to: number]> = [
  ['from the middle of the breakdown onto its first beat', B.from + 58, B.from], ['from the middle of the breakdown onto the build', B.from + 60, U.from],
  ['from the middle of the breakdown onto the drop', B.from + 62, D.from], ['from the middle of the breakdown onto the peak', B.from + 54, P.from], ['from late in the breakdown onto the outro', B.from + 76, O.from],
  ['from late in the build onto the breakdown', U.from + 26, B.from], ['from late in the build onto its first beat', U.from + 24, U.from], ['from late in the build onto the peak', U.from + 26, P.from],
  ['from inside the peak onto its first beat', P.from + 84, P.from], ['from inside the peak onto the drop', P.from + 64, D.from], ['from inside the peak onto the breakdown', P.from + 60, B.from], ['from inside the peak onto the outro', P.from + 88, O.from],
];
for (const show of SHOWS) for (const [what, at, to] of CUES) test(show.name + ', on the decks: a cue ' + what + ': neither the word nor what covers it steps, and it is there again', function () {
  let there = false;
  const wrong = watch(show, at - 12, to + 26, [at, to], function (now, c, inn) { if (now.there && inn > 3 && c === CH.find(function (q) { return Math.round(q.fromBeat) === to; })!.chapter) there = true; });
  assert.deepEqual(wrong, []);
  assert.ok(there, 'the word stands there in the chapter cued to');
});
