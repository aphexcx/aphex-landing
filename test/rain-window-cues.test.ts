// Rain Window when the DJ cues: ONE hot cue from anywhere on a track to anywhere on it, through the page's own deck code
// (cdj.ts: a player's packets, Decks, the Director). Two things hold on every one of them:
//  - the whole sky never flashes twice within a second and a half, and none of the storm's own strikes is a third in sixteen beats:
//    in seconds and in beats HEARD, which no cue sets back. A drop's own flash may be the third (what struck before it was seen);
//  - we stand where the chapter is told from on the first frame of it, with what it is about in the picture.
// The track is the made-up one of cdj.ts; a third round is put behind it here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Frame } from '../src/visualizer/scene';
import { Chapter, Story } from '../src/visualizer/story';
import { FINALE } from '../src/visualizer/scenes/rain-window';
import { LAKE, shoreAt, WIN, WORD_W, WORD_Y } from '../src/visualizer/scenes/rain-window/contract';
import { at as toldAt, dry, inside, length, Part, Player, seen, standing, Thing, v4 } from './rain-window-player';
import { BASE, BEAT, Cdj, ms, Rig } from './cdj';

const SCENE = dry();
const GLARE = (SCENE as unknown as { lens: { uGlare: { value: THREE.Vector3 } } }).lens.uGlare;
const BPM = BASE.bpm;

/** The page plays the made-up track from beat `from`; at beat `cue[0]` the DJ hits a hot cue at beat `cue[1]`, and plays `after` beats on. `each` on every frame: the story, beats heard since the cue. */
function deck(from: number, cue: [number, number], after: number, each: (s: Story, heard: number) => void): void {
  const r = new Rig({}, ['Rain Window']), c = new Cdj(1), scene = r.director.cur.scene as unknown as { story: { drop: 'own' } };
  scene.story = SCENE.story;
  c.load(BASE, 0.05, ms(from), true);
  c.onAir = c.master = true;
  r.cdjs.push(c);
  SCENE.enter(); SCENE.resize(1920, 1080);
  let heard = NaN, last = 0;
  r.each = function () {
    if (!r.lead) return;
    const f = r.director.cur.frame as Frame;
    SCENE.update(f);
    if (heard >= 0) heard += (r.t - last) * BPM / 60;
    last = r.t;
    if (Number.isNaN(heard) && (c.ms - BASE.beats[0].ms) / BEAT >= cue[0]) { c.ms = ms(cue[1]); heard = 0; }
    each(f.story as Story, heard);
  };
  r.run((cue[0] - from + after) * BEAT / 1000);
}
/** The same on a made-up track of any shape, told as the decks tell it, without their packets: for what the short track of cdj.ts has not. */
function tells(track: Part[], from: number, cue: [number, number], after: number, each: (s: Story, heard: number) => void, bpm = BPM): void {
  const p = new Player(bpm, SCENE), step = bpm / 3600;
  p.beat = from;
  let at = from, heard = NaN;
  while (!(heard > after)) {
    if (Number.isNaN(heard) && at >= cue[0]) { at = cue[1]; heard = 0; p.beat += cue[1] - cue[0]; }
    const s = toldAt(track, at);
    p.step(s); each(s, heard);
    at += step; if (heard >= 0) heard += step;
  }
}
/** Three rounds, the third with its storm. */
const TRACK: Part[] = [['intro', 32], ['groove', 32], ['breakdown', 32], ['build', 32], ['drop', 16], ['peak', 48], ['breakdown', 48], ['build', 32], ['drop', 16], ['peak', 32], ['breakdown', 16], ['build', 16], ['drop', 16], ['peak', 64], ['outro', 32]];
interface Place { chapter: Chapter; from: number; len: number; drops: number }
const PLACES: Place[] = (function () { let b = 0, d = 0; return TRACK.map(function (q) { if (q[0] === 'drop') d++; const p = { chapter: q[0], from: b, len: q[1], drops: d }; b += q[1]; return p; }); })();
const name = function (p: Place): string { return p.chapter + ' ' + p.drops; };

/** The storm's light, and the sun's in the lens: the glare that lies over the picture (its blinding middle is gone sooner than the page may tell of the drop), 1.5 for all of it, as uBolt.w has it. */
const boltLight = function (): number { return v4(SCENE, 'uBolt').w; }, sunLight = function (): number { return 1.5 * GLARE.value.y; };
/** One of them comes up: SEEN, a flash one sees, a drop's that is held back too; FULL, one of the whole sky. */
const SEEN = 0.2, FULL = 0.5;
/** A drop's own flash with all its light: well over what one is that is held back (0.35 to 0.47). */
const WHOLE = 0.8;
interface Lit { sec: number; beat: number; own: boolean; top: number }
class Sky {
  all: Lit[] = [];
  private was = [0, 0]; private low = [0, 0]; private counted = [false, false]; private sec = 0; private beat = 0;
  frame(s: Story, bpm: number, dt: number): void {
    this.sec += dt; this.beat += dt * bpm / 60;
    [boltLight(), sunLight()].forEach((v, k) => {
      if (v < this.was[k] - 1e-9) { this.counted[k] = false; this.low[k] = v; }
      // (a strike has begun: what is left of an old one can look a little brighter in the place a cue takes us to)
      else if (v > SEEN && v > this.low[k] + 0.05 && (k === 1 || inside(SCENE).struck < 0.3)) {
        if (!this.counted[k]) { this.counted[k] = true; this.all.push({ sec: this.sec, beat: this.beat, own: s.chapter === 'drop' && s.beatsIn < 1, top: v }); }
        const l = this.all[this.all.length - 1]; l.top = Math.max(l.top, v);
      }
      this.was[k] = v;
    });
  }
  /** What is wrong with them: two whole ones within a second and a half; a third in sixteen beats, held back or not, that is not a drop's own; a drop's own that is held back though nothing was seen in the second and a half before it. */
  wrong(): string {
    const { all } = this, how: string[] = [];
    all.forEach(function (h, i) {
      if (i && h.sec - all[i - 1].sec < 1.45 && Math.min(h.top, all[i - 1].top) > FULL) how.push('two within ' + (h.sec - all[i - 1].sec).toFixed(2) + ' s');
      if (i > 1 && !h.own && h.beat - all[i - 2].beat < 15) how.push('three within ' + (h.beat - all[i - 2].beat).toFixed(1) + ' beats, the last the storm\'s own');
      if (h.own && h.top < WHOLE && !all.slice(0, i).some(function (q) { return h.sec - q.sec < 1.55; })) how.push('the drop is held back to ' + h.top.toFixed(2) + ' and nothing was seen before it');
    });
    return how.join(', ');
  }
}

test('Rain Window, a cue: from anywhere onto any drop the whole sky never flashes twice within a second and a half, and no strike of the storm\'s own is a third in sixteen beats', function () {
  const wrong: string[] = [];
  let flashes = 0, drops = 0;
  const none: string[] = [];
  // through the decks: the track of cdj.ts, from every three beats of its storm and here and there elsewhere, onto both its drops (a few beats back is a roll, no cue)
  const froms = [20, 60, 110, 150]; for (let b = 170; b < 224; b += 3) froms.push(b); froms.push(240, 262, 280, 300, 320, 360);
  for (const at of froms) for (const to of [160, 288]) {
    if (at === to) continue;
    const k = new Sky();
    let top = 0, first = true;
    deck(Math.max(0, at - 17), [at, to], 17, function (s, heard) { k.frame(s, BPM, first ? 0 : 0.017); first = false; if (heard > 0.2 && heard < 1.2 && s.chapter === 'drop') top = Math.max(top, to === 160 ? boltLight() : sunLight()); });
    drops++; flashes += k.all.length; if (top < 0.2) none.push('from beat ' + at + ' to ' + to + ': no flash on the drop');
    const w = k.wrong(); if (w) wrong.push('by the decks, from beat ' + at + ' to ' + to + ': ' + w);
  }
  // and onto the third one, from every chapter, and from inside it back to its first beat
  for (const p of PLACES) for (const part of [0.2, 0.45, 0.7, 0.95]) for (const to of PLACES.filter(function (q) { return q.chapter === 'drop'; })) {
    const at = p.from + p.len * part, k = new Sky();
    if (p === to && part < 0.6) continue;                // (in its first beats that is a roll, no cue)
    tells(TRACK, Math.max(0, at - 17), [at, to.from], 17, function (s) { k.frame(s, BPM, 1 / 60); });
    drops++; flashes += k.all.length;
    const w = k.wrong(); if (w) wrong.push('from the ' + name(p) + ', ' + Math.round(part * 100) + ' percent, to ' + name(to) + ': ' + w);
  }
  assert.deepEqual(wrong, [], wrong.length + ' of ' + drops);
  assert.deepEqual(none, []);
  assert.ok(flashes > drops, flashes + ' flashes in ' + drops + ' cues');
});

test('Rain Window, a cue: onto one of the four beats before a drop, so that the drop comes by itself a moment later: the same holds, and the drop has its flash', function () {
  const wrong: string[] = [], none: string[] = [];
  let cues = 0, whole = 0;
  const froms = [60, 150]; for (let b = 170; b < 224; b += 3) froms.push(b); froms.push(262, 320);
  // through the decks, onto both drops of cdj.ts; and onto the third on the longer track
  for (const at of froms) for (const drop of [160, 288]) for (const early of [1, 2, 3, 4]) {
    const k = new Sky(); let first = true, top = 0;
    deck(at - 17, [at, drop - early], early + 17, function (s, heard) { k.frame(s, BPM, first ? 0 : 0.017); first = false; if (heard > early && heard < early + 1.2 && s.chapter === 'drop') top = Math.max(top, drop === 160 ? boltLight() : sunLight()); });
    const what = 'by the decks, from beat ' + at + ' to ' + early + ' before the drop at ' + drop, w = k.wrong();
    cues++; if (top > 0.5) whole++;
    if (w) wrong.push(what + ': ' + w);
    if (top < 0.3) none.push(what + ': no flash on it: ' + top.toFixed(2));
  }
  for (const p of PLACES) for (const part of [0.3, 0.5, 0.7, 0.9]) for (const to of PLACES.filter(function (q) { return q.chapter === 'drop'; })) for (const early of [1, 2, 3, 4]) {
    const at = p.from + p.len * part, k = new Sky(), jump = to.from - early - at;
    if (jump < 1.5 && jump > -9) continue;               // (no cue: it plays on, or it is a roll)
    tells(TRACK, Math.max(0, at - 17), [at, to.from - early], early + 17, function (s) { k.frame(s, BPM, 1 / 60); });
    const w = k.wrong(); cues++;
    if (w) wrong.push('from the ' + name(p) + ', ' + Math.round(part * 100) + ' percent, to ' + early + ' before ' + name(to) + ': ' + w);
  }
  assert.deepEqual(wrong, [], wrong.length + ' of ' + cues);
  assert.deepEqual(none, []);
  assert.ok(whole > 100, 'most of them whole: ' + whole);
});

test('Rain Window, coming in: wherever the show brings the scene in, before a drop or in one, and whatever cue follows, no flash is counted that nobody has seen: the drop that comes is held back only where something struck before it', function () {
  const wrong: string[] = [];
  let came = 0, drops = 0;
  const count = function (k: Sky, what: string): void { const w = k.wrong(); came++; if (k.all.some(function (h) { return h.own; })) drops++; if (w) wrong.push(what + ': ' + w); };
  for (const bpm of [124, 138, 174]) for (const to of PLACES.filter(function (q) { return q.chapter === 'drop'; })) for (const early of [0.1, 0.5, 1, 2, 3, 4, 6]) {
    const k = new Sky(), from = to.from - early;
    tells(TRACK, from, [from, from], early + 17, function (s) { k.frame(s, bpm, 1 / 60); }, bpm);
    count(k, bpm + ', it comes in ' + early + ' before ' + name(to));
  }
  // it comes in somewhere in the second round's drop, or after it, and a second later the DJ cues onto a drop
  for (const to of PLACES.filter(function (q) { return q.chapter === 'drop' && q.drops !== 2; })) for (const p of PLACES.filter(function (q) { return q.drops === 2; })) for (const into of [0.5, 3.5, 5, 7, 9, 12]) {
    const k = new Sky(), from = p.from + into;
    tells(TRACK, from, [from + 1.5, to.from], 17, function (s) { k.frame(s, BPM, 1 / 60); });
    count(k, 'it comes in ' + into + ' into the ' + name(p) + ', a cue to ' + name(to) + ' a beat and a half on');
  }
  assert.deepEqual(wrong, [], wrong.length + ' of ' + came);
  assert.ok(drops > 0.95 * came, drops + ' drops of ' + came);
});

test('Rain Window, the sky: where a drop comes straight out of a groove or a peak and the decks know of it, the storm keeps away before it: no two flashes in a second and a half, no three in sixteen beats, the drop\'s own counted', function () {
  const wrong: string[] = [];
  let flashes = 0;
  for (const early of [0, 4, 8, 12]) for (const bpm of [124, 150, 174]) for (const groove of [32, 48, 64]) {   // (wherever in the music's count of sixteen the drop falls)
    const track: Part[] = [['intro', 16 + early], ['groove', groove], ['drop', 16], ['peak', 32]], k = new Sky(), until = 16 + early + groove + 24;
    tells(track, 0, [until, until], 0, function (s) { k.frame(s, bpm, 1 / 60); }, bpm);
    flashes += k.all.length;
    k.all.forEach(function (h, i) {
      const what = 'a groove of ' + groove + ', ' + early + ' beats later, ' + bpm + (h.own ? ', the drop' : '') + ': ';
      if (i && h.sec - k.all[i - 1].sec < 1.45) wrong.push(what + 'two within ' + (h.sec - k.all[i - 1].sec).toFixed(2) + ' s');
      if (i > 1 && h.beat - k.all[i - 2].beat < 15) wrong.push(what + 'three within ' + (h.beat - k.all[i - 2].beat).toFixed(1) + ' beats');
    });
  }
  assert.ok(flashes > 100, flashes + ' flashes');
  assert.deepEqual(wrong, []);
});

let SILL: Thing[] = [];
/** Is a place in the picture, this much of the way to its edge at most. */
function near(p: THREE.Vector3, edge = 1): boolean { const q = p.clone().project(SCENE.camera); return q.z < 1 && Math.abs(q.x) < edge && Math.abs(q.y) < edge; }
/** What the chapter is about, on the first frame of it. */
function missing(p: Place): string {
  const eye = SCENE.camera.position, look = inside(SCENE).look, W = inside(SCENE).uCloudWord.value;
  const out = function (x: number, y: number): THREE.Vector3 { return new THREE.Vector3(x, y, -1).multiplyScalar(10).add(eye); };   // (a direction of the outside)
  const word = [-0.9, 0, 0.9].map(function (k) { return new THREE.Vector3(k * WORD_W, WORD_Y, 0); }), cloud = [-0.9, 0, 0.9].map(function (k) { return out(W.x + k * W.z, W.y); });
  const need = function (ok: boolean, what: string): string { return ok ? '' : what + ' '; };
  if (p.chapter === 'intro') return need(look.aloft > 0.9 && inside(SCENE).at.z < -5, 'the storm\'s clouds');
  if (p.drops >= FINALE) return need(cloud.every(function (q) { return near(q); }), 'the word in the storm');
  // the first groove is told from over the lake: we have come out of the clouds, and what we look at is the water beyond the shore
  if (p.drops === 0 && p.chapter === 'groove') {
    const e = (SCENE as unknown as { outside: THREE.PerspectiveCamera }).outside.position, d = SCENE.camera.getWorldDirection(new THREE.Vector3()), far = (e.y - LAKE) / Math.max(1e-6, -d.y);
    return need(look.aloft < 0.05 && e.y > 15 && e.y < 25 && e.z < -10, 'the height over the shore') + need(-(e.z + d.z * far) > shoreAt(e.x + d.x * far) + 10, 'the lake');
  }
  let how = need(inside(SCENE).at.z > 3 && look.aloft < 0.05, 'the room');
  if (p.drops === 0 && p.chapter === 'breakdown') how += need(cloud.every(function (q) { return near(q); }), 'the word in the clouds');
  else if (p.drops === 1 && p.chapter === 'build') how += need(seen(SCENE.camera, SILL[0]) > 0.97 && near(new THREE.Vector3(0, WIN[2], 1.5)), 'the photograph and the word\'s light');
  else how += need(word.every(function (q) { return near(q); }), 'the word');
  if (p.drops === 2 && p.chapter === 'drop') { const S = v4(SCENE, 'uSunAt'); how += need(near(out(S.x, S.y), 0.95) && GLARE.value.x > 0.2, 'the sun into the lens'); }
  return how;
}
test('Rain Window, a cue: from any chapter onto the first beat of any other we stand where it is told from on its first frame, with what it is about in the picture', async function () {
  SILL = await standing(SCENE);
  const wrong: string[] = [];
  let arrivals = 0;
  for (const p of PLACES) for (const part of [0.3, 0.8]) for (const to of PLACES) {
    const at = p.from + p.len * part;
    if (to.chapter === p.chapter && to.drops === p.drops && p.len * part < 9) continue;
    let there = false;
    tells(TRACK, Math.max(0, at - 6), [at, to.from + 0.02], 0.2, function (s, heard) { if (heard >= 0 && !there) { there = true; arrivals++; const m = missing(to); if (m) wrong.push('from the ' + name(p) + ', ' + Math.round(part * 100) + ' percent, to ' + name(to) + ': not in the picture: ' + m); } });
  }
  assert.ok(arrivals > 300, arrivals + ' arrivals');
  assert.deepEqual(wrong.slice(0, 40), [], wrong.length + ' of ' + arrivals);
});

test('Rain Window, a cue: the same through the decks: from the photograph onto the second drop the word is as wide as the picture and the sun in the lens, on the first frame the page tells it', async function () {
  SILL = await standing(SCENE);
  for (const at of [240, 252, 260, 270, 280, 200, 320]) {
    let there = false;
    deck(at - 20, [at, 288], 3, function (s, heard) {
      if (there || !(heard >= 0) || s.chapter !== 'drop' || s.drops !== 2) return;
      there = true;
      assert.equal(missing({ chapter: 'drop', from: 288, len: 16, drops: 2 }), '', 'from beat ' + at + ', ' + heard.toFixed(2) + ' beats after the cue');
      assert.ok(GLARE.value.x > (at < 224 ? 0.25 : 0.95), 'from beat ' + at + ': all of the flash is there as we arrive: ' + GLARE.value.x.toFixed(2));   // (out of the storm it may be held back)
    });
    assert.ok(there, 'from beat ' + at);
  }
});

test('Rain Window, a cue: where the music simply goes on, or loops a few beats, the camera never jumps', function () {
  for (const [from, cue] of [[92, [9999, 0]], [156, [9999, 0]], [222, [9999, 0]], [254, [9999, 0]], [286, [9999, 0]], [300, [9999, 0]], [150, [158, 154]], [150, [162, 158]], [220, [226, 222]], [250, [258, 254]]] as Array<[number, [number, number]]>) {
    const was = new THREE.Vector3(), aim = new THREE.Vector3(), aim0 = new THREE.Vector3();
    let frames = 0, most = 0, turn = 0;
    tells([['intro', 32], ['groove', 64], ['breakdown', 32], ['build', 32], ['drop', 16], ['peak', 48], ['breakdown', 32], ['build', 32], ['drop', 16], ['peak', 48], ['outro', 32]], from, cue[0] === 9999 ? [from + 2, from + 2] : cue, 10, function () {
      SCENE.camera.getWorldDirection(aim);
      if (frames++ > 1) { most = Math.max(most, was.distanceTo(inside(SCENE).at)); turn = Math.max(turn, aim.angleTo(aim0)); }
      was.copy(inside(SCENE).at); aim0.copy(aim);
    });
    assert.ok(frames > 200 && most < 0.45 && turn < 0.05, 'from beat ' + from + ', ' + cue.join(' to ') + ': in one frame ' + most.toFixed(2) + ', ' + turn.toFixed(3));
  }
  assert.ok(length(TRACK) > 0);
});
