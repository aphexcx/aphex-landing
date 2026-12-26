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
import { Chapter, STORY_AT_REST } from '../src/visualizer/story';
import { emptyLook, lookOf, NixieDriver } from '../src/visualizer/scenes/nixie';
import { Particles } from '../src/visualizer/scenes/particles';
import { Chamber } from '../src/visualizer/scenes/chamber';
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

/** Chamber: the word before the camera, the steam before it in the corridor, the pillars between us and it in the hall. */
interface Hall { u: Record<string, { value: unknown }>; logo: THREE.Mesh; camera: THREE.PerspectiveCamera }
const clear = function (a: number, b: number, x: number): number { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
let hall: Chamber | null = null;
function num(k: string): number { return (hall as unknown as Hall).u[k].value as number; }
function vec(k: string): THREE.Vector3 { return (hall as unknown as Hall).u[k].value as THREE.Vector3; }
/** How far the camera is from the nearest pillar's axis. */
function toPillar(): number {
  const at = vec('uHallPos'), past = num('uHScroll') % 10;
  return Math.min(...[-8.5, 8.5].map(function (x) { return Math.hypot(at.x - x, Math.min(past, 10 - past)); }));
}
function chamberSeen(): Seen {
  const c = hall || (hall = new Chamber());
  c.resize(1920, 1080); c.enter();
  const h = c as unknown as Hall, p = new THREE.Vector3(), m = new THREE.Matrix3();
  return {
    name: 'Chamber',
    update: function (f) { c.update(f); },
    letters: function () {
      h.camera.updateMatrixWorld();
      const steam = h.u.uSteam.value as THREE.Vector2, eye = vec('uHallPos'), share = num('uInHall'), half = num('uLogoS'), past = num('uHScroll') % 10;
      m.copy(h.u.uLogoHallRot.value as THREE.Matrix3).transpose();
      return AT.map(function (x) {
        p.set((x - 0.2) * 5, -1, 0).applyMatrix4(h.logo.matrix).project(h.camera); const x0 = p.x, y0 = p.y;
        p.set((x + 0.2) * 5, 1, 0).applyMatrix4(h.logo.matrix).project(h.camera);
        let seen = inside(Math.min(x0, p.x), Math.max(x0, p.x), Math.min(y0, p.y), Math.max(y0, p.y));
        p.set(x * 5, 0, 0).applyMatrix4(h.logo.matrix); // from the eye
        const rr = Math.hypot(p.x, p.y) / Math.max(-p.z, 0.1);
        seen *= 1 - steam.x * (1 - share) * (steam.y > 0 ? clear(1.9 * steam.y - 0.55, 1.9 * steam.y, rr) : 1);
        if (share > 0) { // (in a passage the hall is a part of the picture)
          let between = 1;
          p.set(x * half, 0, 0).applyMatrix3(m).add(vec('uLogoHall')).sub(eye); // in the hall, from the eye
          const far = Math.hypot(p.x, p.z), dx = p.x / far, dz = p.z / far, wide = 0.2 * half / far;
          for (const side of [-8.5, 8.5]) for (let k = 0; k < 9; k++) {
            const qx = side - eye.x, qz = past - 10 * k, along = qx * dx + qz * dz;
            if (along > 1 && along < far - 1) between *= clear(0.75 - wide * along, 0.75 + wide * along, Math.abs(qx * dz - qz * dx));
          }
          seen *= 1 - share + share * between;
        }
        return seen;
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
/** Asks that the word is away between two beats, whole on others, and that no letter comes or goes in one frame (where a pillar goes by close to us, `word`: no fifth of the word). */
function asks(name: string, l: Look[], away: Array<[number, number]>, whole: Array<[number, number]>, word = false): void {
  for (const [a, b] of away) for (const x of l) if (x.b >= a && x.b <= b) assert.ok(x.whole < 0.02, name + ': at beat ' + x.b.toFixed(1) + ' there is still ' + (x.whole * 100).toFixed(0) + '% of the word');
  for (const [a, b] of whole) for (const x of l) if (x.b >= a && x.b <= b) assert.ok(x.whole > 0.97, name + ': at beat ' + x.b.toFixed(1) + ' there is only ' + (x.whole * 100).toFixed(0) + '% of the word');
  if (word) l.forEach(function (x, i) { if (i && x.b > 1) assert.ok(Math.abs(x.whole - l[i - 1].whole) < 0.2, name + ': the word goes from ' + l[i - 1].whole.toFixed(2) + ' to ' + x.whole.toFixed(2) + ' in one frame at beat ' + x.b.toFixed(2)); });
  else l.forEach(function (x, i) { if (i && x.b > 1) x.letters.forEach(function (v, n) { assert.ok(Math.abs(v - l[i - 1].letters[n]) < 0.13, name + ': letter ' + n + ' goes from ' + l[i - 1].letters[n].toFixed(2) + ' to ' + v.toFixed(2) + ' in one frame at beat ' + x.b.toFixed(2)); }); });
}
/** One hot cue from beat `at` inside a chapter back to that chapter's own first beat, and then the chapter as it plays on: what is seen after the cue, by the track's own count. */
function backToItsStart(make: () => Seen, c: Chapter, nth: number, at: number, beats: number): Look[] {
  const from = line(c, nth).from, out: Look[] = [], booth = new Booth(make(), from + at - 6);
  let cued = false;
  const look = function (f: Frame, l: number[]): void { // (the decks tell of the cue a few frames late: until then the count is the old one's)
    if (cued && f.story.chapter === c && (out.length || f.story.beatsIn < at / 2)) out.push({ b: f.story.beatsIn, whole: l.reduce(function (s, x) { return s + x; }, 0) / l.length, letters: l });
  };
  booth.play(6, look);
  booth.deck.ms = msOf(from); cued = true;
  booth.play(beats, look);
  assert.ok(out.length > beats * 20 && out[0].b < 1 && Math.abs(out[out.length - 1].b - beats) < 1, c + ' again from its first beat: ' + out.length + ' frames, beat ' + out[0].b.toFixed(1) + ' to ' + out[out.length - 1].b.toFixed(1));
  return out;
}
/** Beats a show plays before such a cue: what covers the word closes in eight. */
const LEAD = 10;
/** One hot cue from the middle of each chapter, and from the places `also` names (in the midst of the word's going, with at most so much of it there still), onto the first beat of each and into each of those places: the word goes and comes over frames there too. */
function cues(make: () => Seen, most: number, also: Array<[c: Chapter, nth: number, beat: number, there: number]>, word = false): void { // word: of the whole word (a pillar that whips by at the peak's pace covers a letter in two frames)
  const CH: Array<[Chapter, number]> = [['groove', 0], ['breakdown', 0], ['build', 0], ['drop', 0], ['peak', 0], ['breakdown', 1], ['peak', 1], ['outro', 0]];
  const from1 = CH.map(function ([c, n]): [Chapter, number, number] { return [c, n, line(c, n).long / 2]; }).concat(also.map(function (x): [Chapter, number, number] { return [x[0], x[1], x[2]]; }));
  const onto = CH.map(function ([c, n]): [Chapter, number, number] { return [c, n, 0]; }).concat(also.map(function (x): [Chapter, number, number] { return [x[0], x[1], x[2]]; }));
  for (const [from, n, at] of from1) for (const [to, m, into] of onto) {
    if (to === 'drop' || (from === to && n === m && at === into)) continue;
    const booth = new Booth(make(), line(from, n).from + at - LEAD);
    let was: number[] = [], since = -1, there = 1;
    const look = function (f: Frame, letters: number[]): void {
      const l = word ? [letters.reduce(function (s, x) { return s + x; }, 0) / letters.length] : letters;
      if (was.length && f.story.chapter !== 'drop') l.forEach(function (v, i) { assert.ok(Math.abs(v - was[i]) < most, booth.seen.name + ', cue from beat ' + at + ' of ' + from + ' ' + n + ' to beat ' + into + ' of ' + to + ' ' + m + ': letter ' + i + ' goes from ' + was[i].toFixed(2) + ' to ' + v.toFixed(2) + ' in one frame, ' + since + ' frames after it'); });
      was = l; if (since >= 0) since++;
    };
    booth.play(LEAD, function (f, letters) { there = letters.reduce(function (s, x) { return s + x; }, 0) / letters.length; look(f, letters); });
    for (const x of also) if (x[0] === from && x[1] === n && x[2] === at) assert.ok(there <= x[3], booth.seen.name + ', beat ' + at + ' of ' + from + ' ' + n + ': ' + (100 * there).toFixed(0) + '% of the word is there as the cue comes');
    booth.deck.ms = msOf(line(to, m).from + into); since = 0;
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
test('Nixie: whatever the length of a peak, the word is back before it ends, and goes only where there is time for that', function () {
  let went = 0;
  for (const drops of [1, 2]) for (let len = 16; len <= 400; len += 4) for (let b = 0; b <= len; b += 0.5) {
    const l = lookOf(Object.assign({}, STORY_AT_REST, { chapter: 'peak' as Chapter, beatsIn: b, beatsLeft: len - b, p: b / len, drops }), 0, emptyLook());
    if (l.sink > 0.99 || l.down > 0.99) went++;
    if (b > len - 1) assert.ok(l.sink < 0.01 && l.down < 0.01, 'a peak of ' + len + ' beats ends with the word away: set ' + l.sink.toFixed(2) + ', left behind ' + l.down.toFixed(2));
  }
  assert.ok(went > 1000, 'it goes: ' + went);
});
test('Nixie: after a hot cue the word goes and comes over frames', function () { cues(nixieSeen, 0.2, [['peak', 0, 47, 0.1], ['peak', 0, 54, 0], ['peak', 0, 108, 0], ['peak', 1, 24, 0], ['peak', 1, 29, 0.5]]); });

test('Particles: in a groove the letters go into a small wheel of sparks for a phrase, and are back before the next', function () {
  asks('the groove', through(particlesSeen, 'groove', 0), [[42.5, 48], [106.5, 112]], [[8, 34], [54, 98], [118, 127]]);
});
test('Particles: in the peak the phoenix closes its wings before the word and throws them open on a phrase line; later the word goes up into a wheel of fire and is wound out of it', function () {
  for (const nth of [0, 1]) asks('peak ' + nth, through(particlesSeen, 'peak', nth), [[58.5, 64], [103.5, 112], [186.5, 192]], [[1, 52], [68, 96], [118, 180], [196, 223]]);
});
test('Particles: after a hot cue the word goes and comes over frames', function () { cues(particlesSeen, 0.2, [['groove', 0, 45, 0], ['peak', 0, 57, 0.7], ['peak', 0, 62, 0], ['peak', 0, 101, 0.4], ['peak', 0, 108, 0]]); });

test('Chamber: in a groove steam comes before the word and tears open again; in a long breakdown we turn to the windows, and later float up the side aisle', function () {
  asks('the groove', through(chamberSeen, 'groove', 0), [[45, 53.5], [109, 117.5]], [[4, 36], [60, 100], [124, 127]]);
  const b = through(chamberSeen, 'breakdown', 0);
  asks('the breakdown', b, [[47, 60]], [[12, 34], [76, 92]], true);
  // in the aisle the pillars pass before it: again and again much of it is hidden, and much of it seen
  const aisle = b.filter(function (x) { return x.b > 108 && x.b < 132; }).map(function (x) { return x.whole; });
  let turns = 0, low = false;
  for (const w of aisle) { if (!low && w < 0.45) { low = true; turns++; } if (low && w > 0.8) low = false; }
  assert.ok(turns >= 5, 'pillars before it: ' + turns + ', ' + Math.min(...aisle).toFixed(2) + ' to ' + Math.max(...aisle).toFixed(2));
});
test('Chamber: on the way into the side aisle and out of it, also after a cue, the camera never comes near a pillar', function () {
  const away = function (f: Frame): void { if (num('uInHall') > 0) assert.ok(toPillar() > 1.6, 'only ' + toPillar().toFixed(2) + ' from a pillar\'s middle at beat ' + f.story.beatsIn.toFixed(1) + ' of the ' + f.story.chapter); };
  const at = line('breakdown');
  const whole = new Booth(chamberSeen(), at.from - 4);
  let most = 0;
  whole.play(at.long + 40, function (f) { away(f); most = Math.max(most, vec('uHallPos').x); });
  assert.ok(most > 10.5, 'it was in the aisle: ' + most.toFixed(1));
  for (const from of [98, 101, 104, 120, 136, 141]) for (const to of ['build', 'peak', 'outro', 'groove'] as Chapter[]) {
    const b = new Booth(chamberSeen(), at.from + from - 14);
    b.play(14, away);
    b.deck.ms = msOf(line(to).from);
    b.play(16, away);
    if (to === 'groove') { // and into the breakdown again: it begins in the nave
      b.deck.ms = msOf(at.from);
      b.play(16, function (f) { if (f.story.chapter === 'breakdown') assert.ok(Math.abs(vec('uHallPos').x) < 2, 'the next breakdown begins at ' + vec('uHallPos').x.toFixed(1)); });
    }
    assert.ok(Math.abs(vec('uHallPos').x) < 2, 'cued out of the aisle to the ' + to + ' it is back in the nave: ' + vec('uHallPos').x.toFixed(1));
  }
});
test('Chamber: in the outro the word goes out with the windows for a while, among the candles, and lights up again', function () {
  const at = line('outro'), b = new Booth(chamberSeen(), at.from - 6), l: Array<[number, number]> = [];
  b.play(at.long + 5, function (f) { if (f.story.chapter === 'outro') l.push([f.story.beatsIn, num('uLogoLight')]); });
  assert.ok(l.every(function (x) { return x[0] < 38 || x[0] > 43 || x[1] < 0.12; }), 'dark');
  assert.ok(l.every(function (x) { return x[0] > 18 && x[0] < 62 || x[1] > 0.55; }), 'lit');
  l.forEach(function (x, i) { if (i) assert.ok(Math.abs(x[1] - l[i - 1][1]) < 0.03, 'in one frame from ' + l[i - 1][1].toFixed(2) + ' to ' + x[1].toFixed(2)); });
});
test('Chamber: after a hot cue the word goes and comes over frames', function () { cues(chamberSeen, 0.3, [['groove', 0, 50, 0], ['breakdown', 0, 53, 0], ['breakdown', 0, 120, 0.1]], true); });

test('Chamber: after one hot cue inside a peak its places to stand come on the chapter\'s own beats, down in the crowd with heads before the letters on the same ones as ever', function () {
  const at = line('peak'), crowd = function (from: number, cue: [number, number] | null, to: number): string {
    const b = new Booth(chamberSeen(), at.from + from), on: number[] = [], see = function (f: Frame): void { if (f.story.chapter === 'peak' && (hall as unknown as { look: { y: number } }).look.y < 4) on.push(Math.floor(f.story.beatsIn / 4) * 4); };
    b.play((cue ? cue[0] : to) - from, cue ? function () { /* */ } : see);
    if (cue) { b.deck.ms = msOf(at.from + cue[1]); b.play(1, function () { /* */ }); b.play(to - cue[1] - 1, see); }
    return Array.from(new Set(on)).filter(function (x) { return x >= 8; }).join(' ');
  };
  const plain = crowd(-10, null, 96);
  assert.ok(plain.split(' ').length >= 3, 'in plain play: ' + plain);
  for (const cue of [[88, 0.02], [70, 0.02], [24, 0.02], [40, 4]] as Array<[number, number]>) assert.equal(crowd(-10, cue, 96), plain, 'cued from beat ' + cue[0] + ' to ' + Math.floor(cue[1]));
  // (cued on so many beats, and the first beat on which we are down there after it: from beat 1 we had not come down yet)
  for (const [from, to, first] of [[6, 14, 12], [6, 12, 12], [6, 22, 64], [1, 17, 64]]) assert.equal(crowd(-10, [from, to], 96), plain.split(' ').filter(function (x) { return Number(x) >= first; }).join(' '), 'cued on from beat ' + from + ' to ' + to);
});

// A moment that comes round in a long chapter begins where the track's own count says, whatever cue came before
test('after a cue from inside a long chapter back to its own first beat the word goes and comes on the same beats of the track as ever', function () {
  for (const at of [84, 108, 190]) asks('Nixie, first peak again from beat ' + at, backToItsStart(nixieSeen, 'peak', 0, at, 130), [[52, 57], [106, 111]], [[12, 41], [68, 90], [126, 129]]);
  for (const at of [24, 100]) asks('Nixie, second peak again from beat ' + at, backToItsStart(nixieSeen, 'peak', 1, at, 50), [[21.5, 26.5]], [[12, 15.5], [33, 49]]);
  for (const at of [45, 110]) asks('Particles, the groove again from beat ' + at, backToItsStart(particlesSeen, 'groove', 0, at, 120), [[42.5, 48], [106.5, 112]], [[12, 34], [54, 98]]);
  for (const at of [62, 84, 190]) asks('Particles, the peak again from beat ' + at, backToItsStart(particlesSeen, 'peak', 0, at, 200), [[58.5, 64], [103.5, 112], [186.5, 192]], [[12, 52], [68, 96], [118, 180]]);
  for (const at of [50, 90]) asks('Chamber, the groove again from beat ' + at, backToItsStart(chamberSeen, 'groove', 0, at, 126), [[45, 53.5], [109, 117.5]], [[12, 36], [60, 100]]);
  for (const at of [55, 120, 150]) asks('Chamber, the breakdown again from beat ' + at, backToItsStart(chamberSeen, 'breakdown', 0, at, 92), [[47, 60]], [[12, 34], [76, 91]], true);
});
