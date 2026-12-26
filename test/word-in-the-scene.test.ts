// The word (APHEX) as a thing among the scene's own things, in Rain Window, Chillwave Planet and Solines: from time to time
// something of the scene stands before it, or it goes away, and it comes back. One table for the three, played through the page's
// own deck code (cdj.ts: a player's packets, Decks, the Director) on made-up tracks as long as real ones:
//  - each of its moments comes, on the beats it belongs to, and the word is out again when it is over;
//  - for most of the track the word is there;
//  - nothing pops: how much of it is covered, and where it stands, never steps in one frame: in a track that simply plays, at
//    every change of chapter, and after ONE hot cue onto any chapter's first beat (a drop is a cut; Rain Window's cue cuts the PLACE
//    we stand in, but what covers the word there, the clouds, is looked at in every frame: it goes over beats, unless the cue takes us
//    from the storm into the room or back). And after every one of those cues the word comes back: each is watched until it has;
//  - each moment that comes round begins on the track's OWN count of the chapter's beats, whatever the DJ did before it: ONE hot cue
//    from later in the chapter back to its first beat, or a loop of four beats held for eight turns.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Frame, Scene, U } from '../src/visualizer/scene';
import { Story } from '../src/visualizer/story';
import { buildMap, TrackMap } from '../src/visualizer/story/map';
import { chillwavePlanet, ChillwavePlanet } from '../src/visualizer/scenes/chillwave-planet';
import { seaHeight, Solines } from '../src/visualizer/scenes/solines';
import { BASE, Cdj, Rig } from './cdj';
import { madeUp, Section } from './made-up-tracks';
import { dry, inside } from './rain-window-player';

const ASPECT = 16 / 9, BPM = BASE.bpm, BEAT = 60000 / BPM, FIRST = 40;
/** How the word stands in a frame: how much of it is covered (0 to 1), and where its middle is (half pictures). */
interface Word { gone: number; x: number; y: number; cover?: Cover }
/** What covers it, each 0 to 1, and whether we are up in the storm (Rain Window: there its cue cuts, and `gone` and the place are not asked right after it). */
interface Cover { sky: boolean; all: Record<string, number> }
interface Case {
  name: string; sections: Section[]; scene: Scene; word: () => Word;
  /** Its moments: chapter and round, the beats of it between which the word has to be gone (`least` of it), and the beat from which it is out again. */
  moments: Array<{ chapter: string; from: number; to: number; least: number; back: number }>;
  /** The most of the track in which more than half of it may be covered. */
  most: number;
  /** A cue is a cut here: the frames right after it are not looked at. */
  cuts: boolean;
}

/** 55 places on the word's box: x and y from -1 to 1. */
const PLACES: Array<[number, number]> = [];
for (const x of [-0.95, -0.5, 0, 0.5, 0.95]) for (let y = -1; y <= 1.01; y += 0.2) PLACES.push([x, y]);
const clamp = function (x: number): number { return Math.max(0, Math.min(1, x)); };
/** The share of the places that is covered, each softly within so much of its edge. `over`: how far inside what covers it a place is. */
function share(over: (x: number, y: number) => number, soft: number): number { return PLACES.reduce(function (n, p) { return n + clamp(0.5 + over(p[0], p[1]) / soft); }, 0) / PLACES.length; }

const rain = dry(), chill = chillwavePlanet(), sol = new Solines();

function rainWord(): Word {
  const s = inside(rain), W = s.uCloudWord.value, sky = (rain as unknown as { sky: Record<string, { value: THREE.Vector4 }> }).sky, bank = sky.uBank?.value, scud = sky.uScud?.value;
  const low = scud && scud.z > 0 ? scud.z * share(function (x) { return 0.85 * scud.y - Math.abs(W.x + x * W.z - scud.x); }, 0.1) : 0;
  const up = inside(rain).look.aloft, fall = function (a: number, b: number, x: number): number { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, finale = (rain as unknown as { whole: boolean }).whole === false;
  // (the cloud on the way up: closed at a third of the way, open again near its end)
  const rising = finale ? fall(0.245, 0.355, up) * (1 - fall(0.57, 0.81, up)) : 0;
  const closed = bank && bank.x > 0 ? share(function (x, y) { return 2.3 * Math.pow(bank.x, 1.5) - 0.55 - W.z * Math.hypot(0.8 * x, 0.3 * y); }, 0.3) * (1 - share(function (x, y) { return 2.7 * bank.y - 0.6 - W.z * Math.hypot(0.8 * x, 0.3 * y); }, 0.5)) : 0;
  // (how much of the low cloud there is, over how much of the picture; how far the towers' heads may stand before the word)
  const lies = scud && scud.z > 0 ? scud.z * clamp((scud.y + 0.65 - Math.abs(scud.x)) / 0.5) : 0, heads = finale ? (bank as unknown as THREE.Vector3).z ?? (rain as unknown as { sky: { uWall: { value: THREE.Vector4 } } }).sky.uWall.value.y : 0;
  return { gone: Math.max(low, closed, rising), x: W.x, y: W.y, cover: { sky: finale, all: { 'the bank': closed, 'the low cloud': lies, 'the cloud on the way up': rising, 'the towers': heads } } };
}

const V = new THREE.Vector3();
function chillWord(): Word {
  const s = chill as unknown as { uniforms: Record<string, THREE.IUniform>; rocks: THREE.Object3D[]; man: THREE.Object3D } & ChillwavePlanet, u = s.uniforms, box = u.uSignBox.value as THREE.Vector4, planet = u.uTuck?.value as THREE.Vector4 | undefined;
  const tan = Math.tan(s.camera.fov * Math.PI / 360), q = s.camera.quaternion;
  const near = [s.rocks[0], s.rocks[1], s.man].filter(function (o) { return o.visible; }).map(function (o) {
    const at = o.position.clone().applyQuaternion(q.clone().invert()), far = -at.z;
    return { x: at.x / far / tan, y: at.y / far / tan, r: o.scale.x / far / tan * (o === s.man ? 0.45 : 0.72) };
  });
  const roll = u.uRoll.value as THREE.Vector4, gone = share(function (x, y) {
    const px = box.x + x * box.z, py = box.y + y * box.w, dir = V.set(px * tan * ASPECT, py * tan, -1).applyQuaternion(q);
    let over = -1;
    for (const o of near) over = Math.max(over, o.r - Math.hypot(px * ASPECT - o.x, py - o.y));
    // the plain, where it is nearer than the word that goes down behind it (the moon's radius is 1800); and the planet, where it goes behind that
    if (s.look.surf < 0.5 && s.look.sink > 0) {
      const d = dir.clone().normalize(), b = -d.y * (1800 + roll.z), under = b * b - (2 * 1800 * roll.z + roll.z * roll.z), far = (u.uSignAt.value as THREE.Vector3).length();
      if (b > 0) over = Math.max(over, Math.min(-dir.y / Math.hypot(dir.x, dir.z) - Math.sqrt(2 * roll.z / 1800), under > 0 ? 0.3 * (1 - (b - Math.sqrt(under)) / far) : -1));
    }
    if (planet && planet.w > 0) { const c = new THREE.Vector3(planet.x, planet.y, planet.z), far = c.length(); over = Math.max(over, Math.asin(planet.w / far) - c.angleTo(dir)); }
    return over;
  }, 0.03);
  return { gone, x: box.x, y: box.y };
}

function solWord(): Word {
  const u = sol.u, sun = u.uSun.value, glass = u.uGlass.value, eye = sol.camera.position.y, wave = u.uGiant.value;
  // the highest water before us, as the camera sees it, or the horizon
  let lip = 0;
  for (let d = 0.8; d < 130; d *= 1.12) lip = Math.max(lip, (seaHeight(0, d, u.uSwp.value, u.uSwa.value, wave) - eye) / d);
  const seen = function (y: number, wide: number): number { return 1 - share(function (_x, k) { return Math.max(0, lip) - (y + k * wide * 0.21); }, 0.05); };
  // (it is the glass before the sun, or the sun itself; one can give way to the other)
  const g = clamp(glass.z), w = clamp(sun.z), there = g + w || 1;
  return { gone: 1 - clamp(g * seen(glass.x, glass.y) + w * seen(sun.x, sun.w)), x: 0, y: (g * glass.x + w * sun.x) / there };
}

const CASES: Case[] = [
  {
    name: 'Rain Window', scene: rain, word: rainWord, cuts: true, most: 0.13,
    sections: [['drums', 8], ['full', 16], ['pads', 16], ['rise', 8], ['full', 16], ['pads', 12], ['rise', 8], ['full', 16], ['pads', 8], ['rise', 8], ['full', 24], ['drums', 10]],
    // (in the first groove we are on our way in: the word stands higher than the picture then, comes into it as that cloud leaves it, and is a sixth wider than it will be behind the window: the cloud leaves a hair of its ends)
    moments: [{ chapter: 'groove 0', from: 29, to: 35, least: 0.88, back: 46 }, { chapter: 'drop 3', from: 9.3, to: 10, least: 0.9, back: 13 }, { chapter: 'peak 3', from: 23, to: 25.5, least: 0.95, back: 32 }, { chapter: 'peak 3', from: 55, to: 57.5, least: 0.95, back: 64 }],
  },
  {
    name: 'Chillwave Planet', scene: chill, word: chillWord, cuts: false, most: 0.16,
    sections: [['drums', 16], ['full', 32], ['pads', 32], ['rise', 16], ['full', 62], ['drums', 10]],
    moments: [{ chapter: 'groove 0', from: 82, to: 85, least: 0.99, back: 96 }, { chapter: 'breakdown 0', from: 36, to: 38, least: 0.8, back: 58 }, { chapter: 'breakdown 0', from: 66, to: 72, least: 0.2, back: 88 },
      { chapter: 'peak 1', from: 50, to: 53, least: 0.96, back: 64 }, { chapter: 'peak 1', from: 114, to: 117, least: 0.96, back: 128 }, { chapter: 'peak 1', from: 178, to: 181, least: 0.96, back: 192 }],
  },
  {
    name: 'Solines', scene: sol, word: solWord, cuts: false, most: 0.32,
    sections: [['drums', 16], ['full', 32], ['pads', 40], ['rise', 16], ['full', 32], ['pads', 8], ['rise', 8], ['full', 40], ['drums', 20]],
    moments: [{ chapter: 'groove 0', from: 82, to: 89, least: 0.9, back: 97 }, { chapter: 'breakdown 0', from: 12, to: 20, least: 0.99, back: 44 }, { chapter: 'peak 1', from: 32, to: 36, least: 0.98, back: 48 }, { chapter: 'peak 2', from: 96, to: 100, least: 0.98, back: 112 }],
  },
];

/** What covers the word has stepped, in this frame: said in words, or nothing. Between the storm and the room, and onto a drop, the whole picture is cut. */
function coverStepped(a: Word, b: Word, hit: boolean): string {
  const p = a.cover, q = b.cover;
  if (!p || !q || hit || p.sky !== q.sky) return '';
  return Object.keys(q.all).filter(function (k) { return Math.abs(q.all[k] - p.all[k]) > STEP; }).map(function (k) { return k + ' ' + p.all[k].toFixed(3) + ' to ' + q.all[k].toFixed(3); }).join(', ');
}
/** The track on a deck, the page's story of it, frame by frame into the scene. `cue`: at a beat, to a beat, ONE hot cue. `loop`: at a beat the four before it are held, for so many turns. */
function deck(c: Case, a: ReturnType<typeof madeUp>, from: number, until: number, cue: [number, number] | null, each: (s: Story, beat: number, since: number) => boolean | void, loop: [number, number] | null = null, tell: ((s: Story, t: number) => Story) | null = null): void {
  const r = new Rig({}, [c.name]), d = new Cdj(1, false), at = function (b: number): number { return FIRST + b * BEAT; }, now = function (): number { return (d.ms - FIRST) / BEAT; };
  (r.director.cur.scene as unknown as { story: unknown }).story = (c.scene as unknown as { story: unknown }).story;
  d.load(a, 0.05, at(from), true); d.onAir = d.master = true; r.cdjs.push(d);
  U.uRes.value.set(1920, 1080);
  c.scene.enter!(); c.scene.resize!(1920, 1080);
  let since = NaN, until1 = Infinity, over = false;
  r.each = function () {
    if (!r.lead) return;
    const f = tell ? Object.assign({}, r.director.cur.frame, { story: tell(r.director.cur.frame.story as Story, r.t) }) : r.director.cur.frame as Frame;
    c.scene.update(f);
    if (since >= 0) since++;
    if (each(f.story as Story, now(), since)) over = true;
    if (cue && Number.isNaN(since) && now() >= cue[0]) { d.ms = at(cue[1]); since = 0; }
    if (loop && Number.isNaN(since) && now() >= loop[0] - 0.1) { d.loop = [at(loop[0] - 4), at(loop[0])]; since = 0; until1 = r.t + loop[1] * 4 * BEAT / 1000; }
    if (r.t > until1) d.loop = null;
  };
  for (let left = until - from; left > 0 && !over; left -= 1) r.run(Math.min(1, left) * BEAT / 1000);   // (`each` says when enough is seen)
}
const tracks = CASES.map(function (c) { const a = madeUp(c.sections, { bpm: BPM, firstMs: FIRST }); return { a, map: buildMap(a) }; });
/** The chapters of a map with their round: 'peak 1' is the one after the first drop. */
function chaptersOf(m: TrackMap): Array<{ name: string; from: number; to: number }> { let n = 0; return m.chapters.map(function (c) { if (c.chapter === 'drop') n++; return { name: c.chapter + ' ' + n, from: c.fromBeat, to: c.toBeat }; }); }
/** The most that may change in one frame: of the word's cover, and of its place. After a cue the whole picture goes to another chapter within a few beats: there the cover may go twice as fast, never in one frame. */
const STEP = 0.16, CUED = 0.32, PLACE = 0.05;
/** Has something of the word stepped from one frame to the next? (Where it stands counts only while it is seen.) */
function stepped(a: Word, b: Word, most = STEP): boolean { return Math.abs(a.gone - b.gone) > most || (Math.min(a.gone, b.gone) < 0.97 && Math.hypot(a.x - b.x, a.y - b.y) > PLACE); }

CASES.forEach(function (c, i) {
  test(c.name + ', the word: something of the scene covers it or takes it away on its beats, it is there again after, for most of the track it is there, and nothing of it pops', function () {
    const { a, map } = tracks[i], all = chaptersOf(map), end = map.chapters[map.chapters.length - 1].toBeat, seen = new Map<string, Array<[number, number]>>(), steps: string[] = [];
    let was: Word | null = null, covered = 0, frames = 0;
    deck(c, a, 0, end - 3, null, function (s) {
      const w = c.word(), name = s.chapter + ' ' + s.drops, hit = s.chapter === 'drop' && s.beatsIn < 0.4;
      if (!seen.has(name)) seen.set(name, []);
      seen.get(name)!.push([s.beatsIn, w.gone]);
      frames++; if (w.gone > 0.5) covered++;
      if (was && !hit && stepped(was, w)) steps.push(name + ' beat ' + s.beatsIn.toFixed(2) + ': covered ' + was.gone.toFixed(2) + ' to ' + w.gone.toFixed(2) + ', at ' + was.x.toFixed(2) + ' ' + was.y.toFixed(2) + ' to ' + w.x.toFixed(2) + ' ' + w.y.toFixed(2));
      was = w;
    });
    for (const m of c.moments) {
      const q = seen.get(m.chapter);
      assert.ok(q, 'the track has a ' + m.chapter + ': ' + all.map(function (x) { return x.name + ' ' + (x.to - x.from); }).join(', '));
      const there = q!.filter(function (x) { return x[0] >= m.from && x[0] <= m.to; }), after = q!.filter(function (x) { return x[0] >= m.back && x[0] <= m.back + 4; });
      assert.ok(there.length > 12 && after.length > 40, m.chapter + ': long enough: ' + there.length + ', ' + after.length);
      const least = Math.min(...there.map(function (x) { return x[1]; })), most = Math.max(...after.map(function (x) { return x[1]; }));
      assert.ok(least >= m.least, m.chapter + ', beats ' + m.from + ' to ' + m.to + ': covered ' + least.toFixed(2));
      assert.ok(most < 0.12, m.chapter + ', from beat ' + m.back + ': it is back, covered ' + most.toFixed(2));
    }
    assert.deepEqual(steps.slice(0, 8), [], steps.length + ' steps');
    assert.ok(covered / frames < c.most, 'covered for ' + (100 * covered / frames).toFixed(1) + ' percent of the track');
  });

  test(c.name + ', the word: ONE hot cue onto any chapter\'s first beat, from the middle of each of its moments: nothing of it pops, and the word comes back', function () {
    const { a, map } = tracks[i], all = chaptersOf(map), steps: string[] = [];
    const lost: string[] = [];
    let cues = 0, longest = 0, slowest = '';
    for (const m of c.moments) {
      const from = all.find(function (x) { return x.name === m.chapter; })!;
      // (half way on its way in, while it is gone, and half way out)
      for (const at of [m.from - 4, (m.from + m.to) / 2, (m.to + m.back) / 2]) for (const to of all) {
        if (Math.abs(to.from - from.from - at) < 9) continue;                                // (a few beats are a roll)
        let was: Word | null = null, back = 0, first = NaN, done = false, sky: boolean | undefined;
        const what = m.chapter + ' beat ' + at.toFixed(1) + ' to ' + to.name;
        cues++;
        // (as long as it takes the word to be back for half a second)
        deck(c, a, from.from + at - 5, from.from + at + 60, [from.from + at, to.from], function (s, _b, since) {
          const w = c.word(), hit = s.chapter === 'drop' && s.beatsIn < 1.2;
          if (was && since > 0) {
            // (from the storm into the room or back everything is another place: there the cut, and the flight through the window, are the scene's own)
            const went = w.cover && w.cover.sky !== sky ? '' : coverStepped(was, w, hit);
            if (went) steps.push(what + ', frame ' + since + ': ' + went);
            if (since > (c.cuts ? 8 : 0) && !hit && stepped(was, w, CUED)) steps.push(what + ', frame ' + since + ': covered ' + was.gone.toFixed(2) + ' to ' + w.gone.toFixed(2) + ', at ' + was.x.toFixed(2) + ' ' + was.y.toFixed(2) + ' to ' + w.x.toFixed(2) + ' ' + w.y.toFixed(2));
          }
          was = w;
          if (!(since > 0)) sky = w.cover?.sky;
          if (since > 0 && !done) { back = w.gone < 0.12 ? back + 1 : 0; if (back === 1) first = since; }
          done = done || (back > 30 && since > 200);
          return done;
        });
        if (!done) lost.push(what); else if (first * 0.017 * BPM / 60 > longest) { longest = first * 0.017 * BPM / 60; slowest = what; }
      }
    }
    assert.ok(cues > 40, cues + ' cues');
    assert.deepEqual(steps.slice(0, 12), [], steps.length + ' steps in ' + cues + ' cues');
    assert.deepEqual(lost, [], 'the word does not come back');
    // (Solines' intro fades its glass in over its first 50 beats)
    assert.ok(longest < (c.name === 'Solines' ? 54 : 24), 'it is back after ' + longest.toFixed(1) + ' beats at the latest: ' + slowest);
  });

  test(c.name + ', the word: each of its moments begins on the track\'s own count, also after ONE hot cue back to the chapter\'s first beat and after a held loop of four beats, and in all of it nothing pops', function () {
    const { a, map } = tracks[i], all = chaptersOf(map), wrong: string[] = [];
    for (const m of c.moments) {
      if (m.chapter.startsWith('drop')) continue;          // (it comes once, with the hit)
      const ch = all.find(function (x) { return x.name === m.chapter; })!, late = Math.min(m.back + 5, ch.to - ch.from - 2);
      const row = function (what: string, from: number, sec: number, cue: [number, number] | null, loop: [number, number] | null, free = true): void {
        const seen: Array<[number, number]> = []; let was: Word | null = null;
        deck(c, a, from, from + sec, cue, function (s, _b, since) {
          const w = c.word(), here = s.chapter + ' ' + s.drops === m.chapter;
          // (only what comes after the cue or the first turn counts)
          const went = was && since > 0 ? coverStepped(was, w, s.chapter === 'drop' && s.beatsIn < 1.2) : '';
          if (went) wrong.push(what + ', frame ' + since + ': ' + went);
          if (since > (c.cuts && cue ? 8 : 0)) {
            if (was && stepped(was, w, CUED)) wrong.push(what + ', ' + s.chapter + ' beat ' + s.beatsIn.toFixed(2) + ': covered ' + was.gone.toFixed(2) + ' to ' + w.gone.toFixed(2) + ', at ' + was.y.toFixed(2) + ' to ' + w.y.toFixed(2));
            if (here) seen.push([s.beatsIn, w.gone]);
          }
          was = w;
        }, loop);
        const part = function (x: number, y: number): number[] { return seen.filter(function (q) { return q[0] >= x && q[0] <= y; }).map(function (q) { return q[1]; }); };
        const there = part(m.from, m.to), after = part(m.back, m.back + 3), before = !free || m.chapter.startsWith('breakdown') ? [0] : part(m.from - 18, m.from - 16);
        if (there.length < 30 || after.length < 30 || !before.length) wrong.push(what + ': not played: ' + there.length + ', ' + after.length + ', ' + before.length);
        else if (Math.min(...there) < m.least || Math.max(...after) > 0.12 || Math.max(...before) > 0.12) wrong.push(what + ': covered ' + Math.max(...before).toFixed(2) + ' before it, ' + Math.min(...there).toFixed(2) + ' in it, ' + Math.max(...after).toFixed(2) + ' after it');
      };
      row(m.chapter + ', beats ' + m.from + ' to ' + m.to + ', cued back from beat ' + late, ch.from + late - 6, 6 + m.back + 5, [ch.from + late, ch.from + 0.02], null);
      row(m.chapter + ', beats ' + m.from + ' to ' + m.to + ', after a loop', ch.from + Math.max(1, m.from - 34), 8 * 4 + 11 + m.back - Math.max(1, m.from - 34), null, [ch.from + Math.max(6, m.from - 20), 8]);
      row(m.chapter + ', beats ' + m.from + ' to ' + m.to + ', a loop on its way in', ch.from + m.from - 8, 8 * 4 + 11 + m.back - m.from + 8, null, [ch.from + m.from - 1, 8], false);
    }
    assert.deepEqual(wrong.slice(0, 14), [], wrong.length + ' wrong');
  });

  test(c.name + ', the word: no moment hangs on a length that changes: chapters of 300 beats by the microphone, which never knows how long one is, and ONE short hot cue of eight beats back, before, in and after each moment: nothing pops', function () {
    const { a, map } = tracks[i], all = chaptersOf(map), wrong: string[] = [];
    // by ear: the chapter goes on, `p` creeps up, and nobody says how much is left (story.ts)
    for (const m of new Set(c.moments.map(function (x) { return x.chapter; }))) {
      if (m.startsWith('drop')) continue;
      const [chapter, round] = m.split(' ');
      let was: Word | null = null, begun = NaN, times = 0, gone = false, frames = 0;
      deck(c, a, 20, 20 + 300, null, function (s) {
        const w = c.word(), went = was ? coverStepped(was, w, false) : '';
        // (by ear a phrase's new view can come while the word is still behind Chillwave Planet's planet: that lets go of it in some six frames)
        if (went || (was && stepped(was, w, CUED))) wrong.push('by ear, ' + m + ' beat ' + s.beatsIn.toFixed(2) + ': covered ' + was!.gone.toFixed(2) + ' to ' + w.gone.toFixed(2) + ' ' + went);
        if (w.gone > 0.5 && !gone) times++;
        gone = w.gone > 0.5 || (gone && w.gone > 0.12);
        was = w; frames++;
      }, null, function (s, t) {
        if (Number.isNaN(begun)) begun = t;
        const b = (t - begun) * BPM / 60;
        return Object.assign({}, s, { chapter, drops: Number(round), beatsIn: b, beatsLeft: null, toDrop: null, p: 1 - Math.exp(-b / 90), source: 'microphone' });
      });
      if (frames < 4000 || times < (chapter === 'breakdown' ? 0 : 3)) wrong.push('by ear, ' + m + ': it went ' + times + ' times in ' + frames + ' frames');
    }
    for (const m of c.moments) {
      const from = all.find(function (x) { return x.name === m.chapter; })!.from;
      for (const at of [m.from - 2, (m.from + m.to) / 2, (m.to + m.back) / 2, m.back - 1]) {
        let was: Word | null = null;
        if (at < 8.1) continue;
        deck(c, a, from + at - 4, from + at + 16, [from + at, from + at - 8], function (s, _b, since) {
          const w = c.word(), hit = s.chapter === 'drop' && s.beatsIn < 1.2, went = was && since > 0 ? coverStepped(was, w, hit) : '';
          if (went || (was && since > (c.cuts ? 8 : 0) && !hit && stepped(was, w, CUED))) wrong.push(m.chapter + ', eight beats back from ' + at.toFixed(1) + ', frame ' + since + ': covered ' + was!.gone.toFixed(2) + ' to ' + w.gone.toFixed(2) + ' ' + went);
          was = w;
        });
      }
    }
    assert.deepEqual(wrong.slice(0, 12), [], wrong.length + ' wrong');
  });
});
