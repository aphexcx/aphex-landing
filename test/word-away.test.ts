// The word is part of the scene (Nixie, Particles, Chamber): now and then something of the scene's own covers it, or it goes away
// for a while and comes back. Played through the deck code (cdj.ts: a player, the decks, the director) on a made-up track with
// long chapters: how much of the word is to be seen in every frame. It goes and comes over beats, never in one frame, also after
// one hot cue onto a chapter's first beat; and for most of the track it is there.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Cdj, Rig } from './cdj';
import { madeUp } from './made-up-tracks';
import { buildMap } from '../src/visualizer/story/map';
import { Frame } from '../src/visualizer/scene';
import { Chapter } from '../src/visualizer/story';
import { NixieDriver } from '../src/visualizer/scenes/nixie';
import { Particles } from '../src/visualizer/scenes/particles';
import { LETTER_CENTERS, LOGO_WIDTH } from '../src/visualizer/logo';

/** What a test sees of a scene: it takes a frame, and says how much of each letter is to be seen (0..1). */
interface Seen { name: string; update(f: Frame): void; letters(): number[] }

const TRACK = madeUp([['drums', 8], ['full', 32], ['pads', 40], ['roll', 8], ['full', 60], ['pads', 16], ['roll', 8], ['full', 60], ['drums', 16]],
  { phrases: [['Intro', 8], ['Up', 32], ['Down', 40], ['Up', 8], ['Chorus', 60], ['Down', 16], ['Up', 8], ['Chorus', 60], ['Outro', 16]] });
const MAP = buildMap(TRACK), BEAT = 60 / TRACK.bpm;
/** Where the nth chapter of a name begins, and how long it is (beats). */
function line(c: Chapter, nth = 0): { from: number; long: number } { const x = MAP.chapters.filter(function (y) { return y.chapter === c; })[nth]; return { from: x.fromBeat, long: x.toBeat - x.fromBeat }; }
function msOf(beat: number): number { const i = Math.min(TRACK.beats.length - 1, Math.floor(beat)); return TRACK.beats[i].ms + (beat - i) * BEAT * 1000; }

/** A show alone on the page and a deck that plays the track, from a beat on. */
class Booth {
  r = new Rig({ [TRACK.id]: 'show' }, ['Show']);
  deck = new Cdj(1);
  constructor(public seen: Seen, from: number) {
    this.r.send({ t: 'track', deck: 1, analysis: TRACK });
    this.deck.ms = msOf(from); this.deck.playing = this.deck.onAir = true;
    this.r.cdjs.push(this.deck);
  }
  /** Plays on; `look` gets each frame with the letters as they are to be seen. */
  play(beats: number, look: (f: Frame, letters: number[]) => void): void {
    this.r.each = () => { const f = this.r.director.cur.frame; this.seen.update(f); if (f.story.source === 'decks') look(f, this.seen.letters()); };
    this.r.run(beats * BEAT);
  }
}

/** How much of a box is inside the picture and over a line (all in the picture's own measure, -1..1). */
function inside(x0: number, x1: number, y0: number, y1: number, floor = -1): number {
  const w = Math.max(0, Math.min(1, x1) - Math.max(-1, x0)) / Math.max(x1 - x0, 1e-6), h = Math.max(0, Math.min(1, y1) - Math.max(floor, y0)) / Math.max(y1 - y0, 1e-6);
  return w * h;
}
const AT = LETTER_CENTERS.map(function (c) { return c / (LOGO_WIDTH / 2); });

/** Nixie: the word in the sky (its frame, the horizon it sets behind, the numbers in its letters' places). */
function nixieSeen(): Seen {
  const d = new NixieDriver();
  return {
    name: 'Nixie',
    update: function (f) { d.update(f); },
    letters: function () {
      const u = d.uniforms, c = d.camera, sky = u.uNxFar.value.z, half = u.uNxFar.value.w * (c.position.z + 150) * u.uNxCamX.value.length();
      const mid = (1 - u.uNxSink.value) * (13 + u.uNxLift.value + half * 0.3) + u.uNxSink.value * (c.position.y - half * 0.95), p = new THREE.Vector3();
      const horizon = p.set(0, c.position.y, -150).project(c).y;
      return AT.map(function (x, i) {
        p.set((x - 0.2) * half, mid - 0.2 * half, -150).project(c); const x0 = p.x, y0 = p.y;
        p.set((x + 0.2) * half, mid + 0.2 * half, -150).project(c);
        return sky * u.uNxSky.value[i].w * inside(x0, p.x, y0, p.y, Math.max(-1, horizon));
      });
    },
  };
}

/** Particles: the letters made of sparks (gone to ash, or into the wheel, each at its turn; behind the closed wings, from above). One scene for all: making its sparks takes a while. */
let sparks: Particles | null = null;
function particlesSeen(): Seen {
  const p = sparks || (sparks = new Particles());
  p.enter();
  const S = (p as unknown as { u: { uS: { value: THREE.Vector4[] } } }).u.uS.value;
  const step = function (a: number, b: number, x: number): number { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  return {
    name: 'Particles',
    update: function (f) { p.update(f); },
    letters: function () {
      return AT.map(function (x) { // sparks up the letter's middle, of the middling kind, as ashOf(), wheelShare() and hiddenAt() have it
        const o = 0.7 * (0.15 + 0.7 * (0.5 - x / 2)), gone = Math.max(step(o, o + 0.3, S[5].x), step(o, o + 0.3, S[9].y)), front = 6.5 - 13 * step(0.4, 1, S[9].x);
        const open = [-2, -1, 0, 1, 2].reduce(function (n, y) { return n + 1 - step(front - 1.4, front + 1.4, y); }, 0) / 5; // from its foot to its top
        return (1 - gone) * (S[9].x > 0 ? open : 1);
      });
    },
  };
}

/** Of one play through a chapter: the word's share a frame, by the beat of the chapter. */
interface Look { b: number; whole: number; letters: number[] }
function through(make: () => Seen, c: Chapter, nth: number): Look[] {
  const at = line(c, nth), out: Look[] = [], booth = new Booth(make(), at.from - 6);
  booth.play(at.long + 6, function (f, l) { if (f.story.chapter === c && f.story.beatsIn < at.long + 1) out.push({ b: f.story.beatsIn, whole: l.reduce(function (s, x) { return s + x; }, 0) / l.length, letters: l }); });
  assert.ok(out.length > at.long * 20, c + ': ' + out.length + ' frames of ' + at.long + ' beats');
  return out;
}
/** Asks that the word is away between two beats, whole on others, and that no letter comes or goes in fewer than about ten frames. */
function asks(name: string, l: Look[], away: Array<[number, number]>, whole: Array<[number, number]>): void {
  for (const [a, b] of away) for (const x of l) if (x.b >= a && x.b <= b) assert.ok(x.whole < 0.02, name + ': at beat ' + x.b.toFixed(1) + ' there is still ' + (x.whole * 100).toFixed(0) + '% of the word');
  for (const [a, b] of whole) for (const x of l) if (x.b >= a && x.b <= b) assert.ok(x.whole > 0.97, name + ': at beat ' + x.b.toFixed(1) + ' there is only ' + (x.whole * 100).toFixed(0) + '% of the word');
  l.forEach(function (x, i) { if (i && x.b > 1) x.letters.forEach(function (v, n) { assert.ok(Math.abs(v - l[i - 1].letters[n]) < 0.13, name + ': letter ' + n + ' goes from ' + l[i - 1].letters[n].toFixed(2) + ' to ' + v.toFixed(2) + ' in one frame at beat ' + x.b.toFixed(2)); }); });
}
/** One hot cue from the middle of each chapter, and from the places `also` names (in the midst of the word's going), onto the first beat of each: the word goes and comes over frames there too. */
function cues(make: () => Seen, most: number, also: Array<[Chapter, number, number]>): void {
  const CH: Array<[Chapter, number]> = [['groove', 0], ['breakdown', 0], ['build', 0], ['drop', 0], ['peak', 0], ['breakdown', 1], ['peak', 1], ['outro', 0]];
  const from1 = CH.map(function ([c, n]): [Chapter, number, number] { return [c, n, line(c, n).long / 2]; }).concat(also);
  for (const [from, n, at] of from1) for (const [to, m] of CH) {
    if (to === 'drop' || (from === to && n === m)) continue;
    const booth = new Booth(make(), line(from, n).from + at - 4);
    let was: number[] = [], since = -1;
    const look = function (f: Frame, l: number[]): void {
      if (was.length && f.story.chapter !== 'drop') l.forEach(function (v, i) { assert.ok(Math.abs(v - was[i]) < most, booth.seen.name + ', cue from beat ' + at + ' of ' + from + ' ' + n + ' to ' + to + ' ' + m + ': letter ' + i + ' goes from ' + was[i].toFixed(2) + ' to ' + v.toFixed(2) + ' in one frame, ' + since + ' frames after it'); });
      was = l; if (since >= 0) since++;
    };
    booth.play(4, look);
    booth.deck.ms = msOf(line(to, m).from); since = 0;
    booth.play(9, look);
  }
}

test('the made-up track has the chapters these tests ask about, long enough', function () {
  assert.deepEqual(MAP.chapters.map(function (c) { return c.chapter + ' ' + Math.round(c.toBeat - c.fromBeat); }), ['intro 32', 'groove 128', 'breakdown 160', 'build 32', 'drop 16', 'peak 224', 'breakdown 64', 'build 32', 'drop 16', 'peak 224', 'outro 64']);
});

test('Nixie: in a long peak the camera leaves the word behind for a phrase, later it sets behind the tubes and rises again; between the two it stands whole in the sky', function () {
  asks('the first peak', through(nixieSeen, 'peak', 0), [[52, 57], [106, 111]], [[9, 41], [68, 90], [126, 184]]);
});
test('Nixie: in the second peak its letters give their places to numbers, one after another, and come back', function () {
  asks('the second peak', through(nixieSeen, 'peak', 1), [[21.5, 26.5]], [[9, 15.5], [33, 190]]);
});
test('Nixie: after a hot cue the word goes and comes over frames', function () { cues(nixieSeen, 0.2, [['peak', 0, 47], ['peak', 0, 54], ['peak', 0, 108], ['peak', 1, 24], ['peak', 1, 29]]); });

test('Particles: in a groove the letters go into a small wheel of sparks for a phrase, and are back before the next', function () {
  asks('the groove', through(particlesSeen, 'groove', 0), [[42.5, 48], [106.5, 112]], [[8, 34], [54, 98], [118, 127]]);
});
test('Particles: in the peak the phoenix closes its wings before the word and throws them open on a phrase line; later the word goes up into a wheel of fire and is wound out of it', function () {
  for (const nth of [0, 1]) asks('peak ' + nth, through(particlesSeen, 'peak', nth), [[58.5, 64], [103.5, 112], [186.5, 192]], [[1, 52], [68, 96], [118, 180], [196, 223]]);
});
test('Particles: after a hot cue the word goes and comes over frames', function () { cues(particlesSeen, 0.2, [['groove', 0, 45], ['peak', 0, 55], ['peak', 0, 62], ['peak', 0, 101], ['peak', 0, 108]]); });
