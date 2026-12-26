// The logo as part of the scene: in Cyber Fuji, Liquid Metal and Zoom Through the scene's own things cover the word or take it
// away for a while. This holds, through the page's own deck code, that it goes and comes over beats and never in one frame: in a
// track that simply plays, over every change of chapter, and after one hot cue from anywhere onto any chapter's first beat.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AT_REST, Frame, U } from '../src/visualizer/scene';
import { CyberFuji } from '../src/visualizer/scenes/cyber-fuji';
import { liquidMetal } from '../src/visualizer/scenes/liquid-metal';
import { ShadertoyDesc } from '../src/visualizer/scenes/shadertoy-kit';
import { infiniteZoom } from '../src/visualizer/scenes/zoom-through';
import { StoryClock } from '../src/visualizer/story';
import { buildMap, TrackAnalysis } from '../src/visualizer/story/map';
import { BASE, BEAT, Cdj, MAP, ms, named, Rig } from './cdj';
import { madeUp } from './made-up-tracks';

// (Zoom Through makes a fine field of the logo's picture at its start: any picture will do)
const canvas = { width: 0, height: 0, getContext: function () { return { drawImage() { /* */ }, getImageData: function () { return { data: new Uint8ClampedArray(canvas.width * canvas.height * 4).map(function (_, i) { return i % 64 < 32 ? 255 : 0; }) }; } }; } };
(globalThis as unknown as { document: unknown }).document = { createElement: function () { return canvas; } };
U.uLogo.value = { image: { width: 64, height: 16 } } as unknown as THREE.Texture;
U.uRes.value.set(1920, 1080);

/** What is seen of the word and of what covers it: each a number that goes from one end to the other by about 1. */
type Seen = { [name: string]: number };
interface Row {
  name: string;
  make(): { update(f: Frame): void; see(): Seen };
  /** How much of the word is there, 0 (none) .. 1. */
  there(s: Seen): number;
}
type Uniforms = { [name: string]: { value: unknown } };
const v4 = function (u: Uniforms, k: string): THREE.Vector4 { return u[k].value as THREE.Vector4; };

const ROWS: Row[] = [
  { name: 'Cyber Fuji',
    make: function () {
      const s = new CyberFuji();
      s.resize(1920, 1080);
      s.enter();
      let u: Uniforms = {};
      s.scene.traverse(function (o) { const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined; if (m && m.uniforms) u = Object.assign(u, m.uniforms); });
      return { update: function (f) { s.update(f); }, see: function () {
        const m = u.uSmother.value as THREE.Vector3, size = s.logo.scale.x * 2; // (its height)
        // how far it stands over the water, in its own height, the bank of mist before it, and the smoke
        return { over: Math.min(1, Math.max(0, s.logo.position.y / size + 0.5)), mist: u.uBank.value as number, smoke: m.x < 0.03 ? 0 : m.x, lifted: m.x < 0.03 ? 0 : m.x * m.y };
      } };
    },
    there: function (s) { return Math.min(s.over, 1 - s.mist, 1 - Math.max(0, s.smoke - s.lifted)); } },
  { name: 'Liquid Metal',
    make: function () {
      const s = liquidMetal(), u = s.uniforms as Uniforms, desc = (s as unknown as { desc: ShadertoyDesc }).desc;
      let drops: number[][] = [];
      return { update: function (f) { desc.onFrame!(f, s); }, see: function () {
        const a = v4(u, 'lmLetA'), b = v4(u, 'lmLetB'), h = 0.4 * a.x;
        // (the drops that fall by themselves go by the same bars: one in sight that is somewhere else, or gone, a frame later)
        const now = [0, 1].map(function (i) { return (u.lmFall.value as THREE.Vector4[])[i].toArray(); });
        const cut = drops.some(function (d, i) { const n = now[i]; return d[3] > 0.006 && d[2] > -1 && d[2] < 2.6 && (n[0] !== d[0] || n[1] !== d[1] || n[3] < 0.6 * d[3] || Math.abs(n[2] - d[2]) > 0.2); });
        drops = now;
        return { over: Math.min(1, Math.max(0, (a.z + h / 2) / h)), lit: b.w, line: v4(u, 'lmOut').y, wave: 3 * v4(u, 'lmWave').y, cut: cut ? 1 : 0 };
      } };
    },
    there: function (s) { return Math.min(s.over, s.lit / 0.9); } }, // (0.9: as bright as they are in a breakdown)
  { name: 'Zoom Through',
    make: function () {
      const s = infiniteZoom();
      s.enter();
      const u = s.material.uniforms as Uniforms;
      let was = NaN, gone = 0;
      return { update: function (f) { s.update(f); }, see: function () {
        const z = u.uZoom.value as number, d = was === was ? z - was - 1024 * Math.round((z - was) / 1024) : 0;
        was = z; gone += d;
        return { dark: u.uGone.value as number, way: gone };
      } };
    },
    there: function (s) { return 1 - s.dark; } },
];

/** A made-up track (cdj.ts's own if none is named) on a deck from beat `from` on, `beats` of it; at beat `at` the DJ cues to beat `to`. */
function decked(row: Row, track: Partial<TrackAnalysis>, from: number, beats: number, at: number, to: number, each: (s: Seen, chapter: string, beat: number) => void): void {
  const r = new Rig({ 'A|nobody|167': 'x' }, [row.name, 'Horizon']), c = new Cdj(1), s = row.make();
  const colors = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.2, 0.6, 1), c: new THREE.Color(0.05, 0.1, 0.4) };
  r.send({ t: 'track', deck: 1, analysis: named('A', track) });
  c.ms = ms(from); c.playing = c.onAir = true; r.cdjs = [c];
  let cued = false;
  r.each = function () {
    const story = r.director.cur.clock.story;
    s.update(Object.assign({ audio: r.a, t: r.t, beats: r.a.beatPos, travel: r.a.beatPos, dt: 0.017, colors, variant: 0, story }, AT_REST) as Frame);
    if (r.t > 1.2) each(s.see(), story.chapter, c.ms / BEAT); // (the deck has told where it is)
    else s.see();
  };
  for (let i = 0; i < beats * BEAT; i++) { if (!cued && at >= 0 && c.ms >= ms(at)) { cued = true; c.ms = ms(to); } r.step(); }
  assert.ok(at < 0 || cued, 'the cue was made');
}

for (const row of ROWS) {
  test(row.name + ': played by a deck, on and through one hot cue from anywhere onto any chapter, the word goes and comes over beats, never in one frame', function () {
    const bad: string[] = [], away: string[] = [];
    const run = function (from: number, beats: number, at: number, to: number): void {
      let was: Seen | null = null, chapter = '', told = 0;
      decked(row, {}, from, beats, at, to, function (s, now, beat) {
        const label = (at < 0 ? 'played on' : 'cued from beat ' + at + ' to ' + to) + ', ' + now + ' at beat ' + beat.toFixed(2);
        // (a drop is one hit, and the word is its light: there it may come at once, also when the DJ cues back onto it)
        const hits = now === 'drop' && (chapter !== 'drop' || MAP.chapters.some(function (c) { return c.chapter === 'drop' && beat >= c.fromBeat && beat < c.fromBeat + 1.5; }));
        if (was && !hits) for (const k of Object.keys(s)) if (k !== 'cut' && Math.abs(s[k] - was[k]) > 0.14 && told++ < 2) bad.push(label + ': ' + k + ' goes from ' + was[k].toFixed(2) + ' to ' + s[k].toFixed(2));
        if (at < 0 && row.there(s) < 0.1) away.push(now);
        was = s; chapter = now;
      });
    };
    run(100, 284, -1, 0);
    for (const at of [40, 110, 140, 152, 172, 186, 190, 194, 199, 209, 215, 221, 250, 320, 340]) for (const c of MAP.chapters) run(at - 5, 13, at, c.fromBeat);
    assert.deepEqual(bad.slice(0, 12), [], bad.length + ' in all');
    assert.ok(away.length > 200, 'it is away in ' + away.length + ' frames of a track that plays');
  });
}

// Two tracks with a chapter as long as his own have: a peak, and a breakdown
const long = function (sections: Parameters<typeof madeUp>[0]): { track: Partial<TrackAnalysis>; chapters: typeof MAP.chapters } {
  const t = madeUp(sections, { bpm: BASE.bpm, firstMs: BASE.beats[0].ms }), track = Object.assign({}, t) as Partial<TrackAnalysis>;
  delete track.id; delete track.title;
  return { track, chapters: buildMap(t).chapters };
};
const PEAK = long([['drums', 8], ['full', 8], ['pads', 16], ['rise', 8], ['full', 52], ['drums', 4]]), CALM = long([['drums', 8], ['full', 12], ['pads', 36], ['rise', 8], ['full', 24], ['drums', 8]]);
for (const row of ROWS) {
  test(row.name + ': what comes round in a long chapter comes on the track\'s own count, also after a hot cue back to the chapter\'s first beat, and the word is there again after it', function () {
    for (const [name, on] of [['peak', PEAK], ['breakdown', CALM]] as Array<[string, typeof PEAK]>) {
      if (row.name === 'Zoom Through' && name === 'breakdown') continue; // (the telescope goes by the chapter's own p)
      const c = on.chapters.find(function (q) { return q.chapter === name && q.toBeat - q.fromBeat > 128; })!;
      assert.ok(c, name + ': ' + JSON.stringify(on.chapters));
      /** The beats of the chapter on which the word goes, after beat `since` of the run (the cue), and how much of it was there at most from then on. */
      const goes = function (from: number, beats: number, at: number, to = c.fromBeat): { beats: number[]; most: number } {
        const out: number[] = [];
        let was = 1, most = 0, cued = at < 0, last = NaN, seen: Seen | null = null;
        decked(row, on.track, from, beats, at < 0 ? -1 : at, to, function (s, now, beat) {
          const there = row.there(s);
          if (seen && now === name) for (const k of Object.keys(s)) assert.ok(Math.abs(s[k] - seen[k]) < 0.14, row.name + ', ' + name + ', cued from ' + (at - c.fromBeat).toFixed(0) + ' to ' + (to - c.fromBeat).toFixed(0) + ', at its beat ' + (beat - c.fromBeat).toFixed(2) + ': ' + k + ' goes from ' + seen[k].toFixed(2) + ' to ' + s[k].toFixed(2));
          seen = s;
          if (!cued && Math.abs(beat - last) > 1) { cued = true; was = there; }
          last = beat;
          if (now === name && cued) { most = Math.max(most, there); if (there < 0.5 && was >= 0.5) out.push(beat - c.fromBeat); }
          was = there;
        });
        return { beats: out, most };
      };
      const plain = goes(c.fromBeat - 5, 110, -1).beats;
      assert.ok(plain.length >= 1, name + ': the word never goes');
      // (every run begins eight beats before the word goes: the deck takes three of them to say where it is)
      // out of one such moment to shortly before the next: that one comes in its place, or not at all
      if (plain.length > 1) for (const short of [2, 3, 6]) {
        const told = goes(c.fromBeat + plain[0] - 8, 25, c.fromBeat + plain[0] + 3, c.fromBeat + plain[1] - short).beats;
        assert.ok(told.every(function (b) { return Math.abs(b - plain[1]) < 2; }), row.name + ', ' + name + ', cued to ' + short + ' beats before it goes at ' + plain[1].toFixed(1) + ': it goes at ' + told);
      }
      for (const after of [4, 12, 30]) {
        const at = c.fromBeat + plain[0] + after, told = goes(c.fromBeat + plain[0] - 8, plain[0] + after + 12, at), label = row.name + ', ' + name + ', cued from its beat ' + (plain[0] + after).toFixed(0) + ' to its first: the word goes at ' + told.beats.map(function (b) { return b.toFixed(1); }) + ', and at ' + plain[0].toFixed(1) + ' when it only plays';
        assert.ok(told.most > 0.95, label + '; after the cue it is never whole');
        assert.ok(told.beats.length === 1 && Math.abs(told.beats[0] - plain[0]) < 1.5, label);
      }
    }
  });
}

/** The ear alone, no decks: its own clock tells the chapters and guesses how far each one is. 100 beats of groove, a breakdown of 200 with a
 *  build in it that was none, a build whose strength comes in jumps, a drop, and a peak until the clock ends it. */
function heard(row: Row, each: (s: Seen, chapter: string, beat: number) => void): void {
  const s = row.make(), clock = new StoryClock(), bpm = 138, DROPS = 332, colors = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.2, 0.6, 1), c: new THREE.Color(0.05, 0.1, 0.4) };
  let was = -1;
  for (let i = 0; i * bpm / 3600 < 500; i++) {
    const beat = i * bpm / 3600, calm = beat >= 100 && beat < DROPS, bi = Math.floor(beat), from = beat >= DROPS ? DROPS : 0, n = bi - from, ph = beat - bi, on = bi !== was;
    const build = beat >= 220 && beat < 226 ? 0.3 : beat >= 300 && calm ? [0.1, 0.35, 0.4, 0.95][Math.floor((beat - 300) / 8)] : 0;
    const audio = { time: beat * 60 / bpm, dt: 1 / 60, bpm, beatPos: beat, beatPhase: ph, beatIndex: n, beatInBar: n % 4, barPhase: (n % 4 + ph) / 4, beat: Math.exp(-ph * 5), kick: calm ? 0 : Math.exp(-ph * 8),
      bass: calm ? 0.1 : 0.6, mid: 0.5, high: 0.5, level: 0.5, intensity: calm ? 0.12 : 1, dropFlash: 0, micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: calm, build,
      onBeat: on, onKick: on && !calm, onBar: on && n % 4 === 0, onPhrase: on && n % 16 === 0, onDrop: on && bi === DROPS, onBreakdown: on && bi === 100, onFalseReturn: false } as unknown as Frame['audio'];
    was = bi;
    const story = clock.update(audio);
    s.update(Object.assign({ audio, t: audio.time, beats: beat, travel: beat, dt: 1 / 60, colors, variant: Math.floor(beat / 16), story }, AT_REST) as Frame);
    each(s.see(), story.chapter, beat);
  }
}
for (const row of ROWS) {
  test(row.name + ': nothing switches where a chapter turns out longer than it seemed: from the microphone, and after a cue of eight beats back', function () {
    const bad: string[] = [], away: { [chapter: string]: number } = {}, whole: { [chapter: string]: number } = {}, long: { [chapter: string]: number } = {};
    const watch = function (label: string): (s: Seen, now: string, beat: number) => void {
      let was: Seen | null = null, chapter = '';
      return function (s, now, beat) {
        const hits = now === 'drop' && chapter !== 'drop';
        if (was && !hits) for (const k of Object.keys(s)) if (Math.abs(s[k] - was[k]) > 0.14) bad.push(label + ', ' + now + ' at beat ' + beat.toFixed(2) + ': ' + k + ' goes from ' + was[k].toFixed(2) + ' to ' + s[k].toFixed(2));
        was = s; chapter = now;
      };
    };
    const ear = watch('the ear');
    heard(row, function (s, now, beat) {
      ear(s, now, beat);
      long[now] = (long[now] || 0) + 1;
      if (row.there(s) < 0.1) away[now] = (away[now] || 0) + 1;
      if (row.there(s) > 0.95) whole[now] = (whole[now] || 0) + 1;
    });
    assert.ok(long.breakdown > 180 * 26 && long.peak > 100 * 26 && long.build > 20 * 26, 'the ear told: ' + JSON.stringify(long));
    for (const c of row.name === 'Zoom Through' ? ['peak'] : ['breakdown', 'peak']) assert.ok(away[c] > 26 && whole[c] > 26, c + ' from the ear: away in ' + away[c] + ' frames, whole in ' + whole[c]);
    for (const [name, on, moments] of [['peak', PEAK, [16, 33, 39, 44, 50, 58]], ['breakdown', CALM, [30, 49, 66, 74, 84, 100]]] as Array<[string, typeof PEAK, number[]]>) {
      const c = on.chapters.find(function (q) { return q.chapter === name && q.toBeat - q.fromBeat > 128; })!;
      for (const b of moments) {
        const at = c.fromBeat + b, see = watch('a deck, cued from beat ' + b + ' of the ' + name + ' to ' + (b - 8));
        let cued = false, last = NaN, most = 0;
        decked(row, on.track, at - 12, 88, at, at - 8, function (s, now, beat) {
          see(s, now, beat);
          if (last === last && beat < last - 1) cued = true;
          last = beat;
          if (cued) most = Math.max(most, row.there(s));
        });
        if (!cued || most < 0.95) bad.push(name + ', cued from beat ' + b + ' to ' + (b - 8) + ': the word is not whole again in the 75 beats after it, ' + most.toFixed(2));
      }
    }
    assert.deepEqual(bad.slice(0, 10), [], bad.length + ' in all');
  });
}

for (const row of ROWS) {
  test(row.name + ': after a cue by 8 or 16 beats forward, or 16 back, from inside what hides the word, everything goes over to its new state in beats, and the word goes only where it goes in plain play', function () {
    const bad: string[] = [];
    for (const [name, on, moments] of [['peak', PEAK, [18, 22, 26, 36, 40, 44, 50, 56]], ['breakdown', CALM, [66, 72, 76, 80, 84, 92, 100]], ['build', CALM, [8, 12, 16]]] as Array<[string, typeof PEAK, number[]]>) {
      const c = on.chapters.find(function (q) { return q.chapter === name && (name === 'build' || q.toBeat - q.fromBeat > 128); })!;
      const run = function (from: number, beats: number, at: number, to: number, each: (s: Seen, b: number, after: boolean) => void): void {
        let last = NaN, after = false;
        decked(row, on.track, c.fromBeat + from, beats, at < 0 ? -1 : c.fromBeat + at, c.fromBeat + to, function (s, now, beat) {
          if (at >= 0 && last === last && Math.abs(beat - last) > 1) after = true;
          last = beat;
          if (now === name) each(s, beat - c.fromBeat, after);
        });
      };
      // the beats on which it is away when the track only plays (it may go two beats sooner: a cue back can find it only half there again)
      const gone: boolean[] = [];
      run(-5, Math.min(125, c.toBeat - c.fromBeat + 4), -1, 0, function (s, b) { if (row.there(s) < 0.5) gone[Math.floor(b)] = true; });
      for (const b of moments) for (const step of [8, 16, -16]) {
        if (b + step > c.toBeat - c.fromBeat - 2 || b + step < 0) continue;
        let was: Seen | null = null, cued = false;
        const label = row.name + ', ' + name + ', cued from beat ' + b + ' to ' + (b + step) + ', at ';
        run(Math.max(-5, b - 26), Math.min(b + 5, 26) + 34, b, b + step, function (s, at, after) {
          if (was) {
            for (const k of Object.keys(s)) if (Math.abs(s[k] - was[k]) > 0.14) bad.push(label + at.toFixed(2) + ': ' + k + ' goes from ' + was[k].toFixed(2) + ' to ' + s[k].toFixed(2));
            if (after && row.there(s) < 0.5 && row.there(was) >= 0.5 && ![-1, 0, 1, 2].some(function (d) { return gone[Math.floor(at) + d]; })) bad.push(label + at.toFixed(2) + ': the word goes, and in plain play it stays');
          }
          was = s; cued = cued || after;
        });
        assert.ok(cued, label + 'the cue was not seen');
      }
    }
    assert.deepEqual(bad.slice(0, 12), [], bad.length + ' in all');
  });
}
