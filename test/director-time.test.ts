// How long a show stays, over rows of what the detector says (a few minutes each, at 60 frames a second).
// Each row is the detector's output as a script (a breakdown begins, the kick is back, a drop), and states
// when the show must hand over: a breakdown and a drop change the chapter of its story, never the show.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Director } from '../src/visualizer/director';
import { DROP_BEATS, MAX_SCENE_SEC, OUTRO_BEATS, PEAK_BEATS } from '../src/visualizer/story';
import { Kind, Scene } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';

function scenes(): Scene[] {
  const kinds: Array<[string, Kind]> = [['p1', 'peak'], ['p2', 'peak'], ['p3', 'peak'], ['p4', 'peak'], ['p5', 'peak'], ['p6', 'peak'],
    ['r1', 'break'], ['r2', 'break'], ['r3', 'break']];
  return kinds.map(function (k): Scene {
    return { name: k[0], kind: k[1], scene: null as never, camera: null as never, bloom: 1,
      enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
  });
}

/** The detector's output: from `at` (beats) on, a breakdown ('bd'), the kick back with no drop ('kick'), a drop. */
type Ev = [number, 'bd' | 'kick' | 'drop'];
interface Row {
  name: string;
  bpm: number;
  beats: number;
  script: Ev[];
  signal?: boolean;   // false: no input at all (nothing heard)
  /** The timeline it must give (segments of the show that holds the screen). */
  expect: (segs: Seg[], rec: Rec) => void;
}
interface Seg { name: string; kind: Kind; from: number; to: number }
interface Rec {
  segs: Seg[];
  /** Beats at which a show began to appear, with the show and what the music was doing. */
  starts: Array<{ at: number; name: string; kind: Kind; leaving: string | null; drop: boolean }>;
  drops: number[];
  /** The beats at which a change of show began. */
  changes: number[];
}

function audioAt(t: number, bpm: number, beatPos: number, bd: boolean, prevBeat: number, drop: boolean, signal: boolean): AudioFrame {
  const bi = Math.floor(beatPos);
  const onBeat = bi > Math.floor(prevBeat);
  return {
    time: t, dt: 1 / 60, bpm, beatPos, beatPhase: beatPos - bi, beatIndex: bi, beatInBar: ((bi % 4) + 4) % 4,
    barPhase: ((((bi % 4) + 4) % 4) + beatPos - bi) / 4, beat: Math.exp(-(beatPos - bi) * 5), kick: 0,
    bass: bd ? 0.1 : 0.8, mid: 0.5, high: 0.5, level: 0.5, intensity: bd ? 0.18 : 1, dropFlash: drop ? 1 : 0,
    micState: signal ? 'live' : 'off', hasSignal: signal, locked: signal, confidence: signal ? 0.5 : 0, breakdown: bd,
    onBeat, onKick: onBeat && !bd, onBar: onBeat && bi % 4 === 0, onPhrase: onBeat && bi % 16 === 0, onDrop: drop,
    onBreakdown: false,
  };
}

/** Runs a row; returns what was on screen. `d.mix` is the share of the screen of the show coming in. */
function run(row: Row, check: (d: Director, a: AudioFrame, beat: number) => void = function () { /* */ }): Rec {
  const s = scenes();
  const d = new Director(s, 0);
  const segs: Seg[] = [];
  const starts: Rec['starts'] = [];
  const drops: number[] = [];
  const changes: number[] = [];
  const evs = row.script.slice().sort(function (x, y) { return x[0] - y[0]; });
  let bd = false;
  let k = 0;
  let prevBeat = -1e-9;
  let seen = new Set<string>();
  const dt = 1 / 60;
  const n = Math.ceil(row.beats * 60 / row.bpm * 60);
  for (let i = 1; i <= n; i++) {
    const t = i * dt;
    const beat = t * row.bpm / 60;
    let drop = false;
    while (k < evs.length && evs[k][0] <= beat) {
      const e = evs[k++];
      if (e[1] === 'bd') bd = true;
      else { if (bd && e[1] === 'drop') drop = true; bd = false; }
    }
    const a = audioAt(t, row.bpm, beat, bd, prevBeat, drop, row.signal !== false);
    prevBeat = beat;
    if (drop) drops.push(beat);
    const was = d.change;
    d.update(a);
    if (d.change && d.change !== was) changes.push(beat);
    // what is on screen this frame
    const vis = new Set<string>();
    if (d.mix > 0) vis.add(d.cur.scene.name);
    if (d.prev && d.mix < 1) vis.add(d.prev.scene.name);
    const leaving = d.prev && d.mix < 1 ? d.prev.scene.name : null;
    vis.forEach(function (name) {
      if (!seen.has(name)) starts.push({ at: beat, name, kind: s.filter(function (x) { return x.name === name; })[0].kind, leaving: leaving === name ? null : leaving, drop });
    });
    seen = vis;
    const hold = d.prev && d.mix < 0.5 ? d.prev.scene : d.cur.scene;
    const last = segs[segs.length - 1];
    if (last && last.name === hold.name) last.to = beat;
    else segs.push({ name: hold.name, kind: hold.kind, from: beat, to: beat });
    check(d, a, beat);
  }
  return { segs, starts, drops, changes };
}

/** What the music may never do, on any row: change the show before its story is told. */
function invariants(row: Row, rec: Rec): void {
  const told = (PEAK_BEATS + DROP_BEATS + OUTRO_BEATS);
  for (let i = 1; i < rec.segs.length; i++) {
    const seg = rec.segs[i - 1], at = rec.changes[i - 1];
    const drops = rec.drops.filter(function (b) { return b <= at && b >= seg.from; });
    const last = drops.length ? drops[drops.length - 1] : NaN;
    const secs = (at - seg.from) * 60 / row.bpm;
    assert.ok(at - last >= told - 0.1 || secs >= MAX_SCENE_SEC, row.name + ': ' + seg.name + ' handed over at beat ' + at.toFixed(1) + ', ' +
      (at - last).toFixed(1) + ' beats after its last drop and ' + secs.toFixed(0) + ' s after it came in');
    // on a phrase line, and never on a drop's own frame
    assert.ok(Math.abs(at - Math.round(at / 4) * 4) < 0.1, row.name + ': the hand-over began off the bar, at ' + at.toFixed(2));
    assert.ok(rec.drops.every(function (b) { return Math.abs(b - at) > 0.5; }), row.name + ': a drop changed the show at ' + at.toFixed(2));
  }
}

/** The shows that held the screen, and the beat each hand-over began: `at` are the beats it must be. */
function handsOver(rec: Rec, at: number[]): void {
  assert.equal(rec.segs.length, at.length + 1, 'the shows: ' + rec.segs.map(function (s) { return s.name + ' ' + s.from.toFixed(0) + '-' + s.to.toFixed(0); }).join(', '));
  at.forEach(function (b, i) { assert.ok(Math.abs(rec.changes[i] - b) < 0.1, 'hand-over ' + (i + 1) + ' at beat ' + rec.changes[i].toFixed(2) + ', not ' + b); });
}

const ROWS: Row[] = [
  {
    // groove 32 bars, a 32-bar breakdown (the detector calls it 3 s in), the drop; groove, a 16-bar breakdown, the drop
    name: 'a clean track with two breakdowns, 126 BPM: one show from its first beat to 40 bars after its last drop', bpm: 126, beats: 640,
    script: [[134, 'bd'], [256, 'drop'], [390, 'bd'], [448, 'drop']],
    expect: function (segs, rec) { handsOver(rec, [608]); },
  },
  {
    name: 'a short 8-bar breakdown with a drop, 132 BPM', bpm: 132, beats: 360,
    script: [[135, 'bd'], [160, 'drop']],
    expect: function (segs, rec) { handsOver(rec, [320]); },
  },
  {
    // inside one breakdown the detector flips four times, then the drop
    name: 'the four-flips case, 128 BPM', bpm: 128, beats: 330,
    script: [[134, 'bd'], [141, 'kick'], [147, 'bd'], [158, 'kick'], [164, 'bd'], [171, 'kick'], [177, 'bd'], [186, 'kick'], [193, 'bd'], [256, 'drop']],
    expect: function (segs, rec) { handsOver(rec, []); },
  },
  {
    // the bass is filtered out for two bars: the detector calls a breakdown 3 s in, the kick is back 0.8 s later
    name: 'a filter dip of two bars, 126 BPM', bpm: 126, beats: 260,
    script: [[134, 'bd'], [136, 'kick']],
    expect: function (segs, rec) { handsOver(rec, []); },
  },
  {
    // a lone hit 8 bars into a long breakdown: the detector takes it for a drop, then the breakdown is back 7 beats later
    name: 'a lone hit in a breakdown, 128 BPM', bpm: 128, beats: 500,
    script: [[134, 'bd'], [166, 'drop'], [173, 'bd'], [320, 'drop']],
    expect: function (segs, rec) { handsOver(rec, [480]); },
  },
  {
    // the DJ stops for a minute (nothing heard: the detector calls a breakdown), then the next track drops
    name: 'a DJ\'s quiet minute, 128 BPM', bpm: 128, beats: 440,
    script: [[134, 'bd'], [256, 'drop']],
    expect: function (segs, rec) { handsOver(rec, [416]); },
  },
  {
    // drum and bass: the detector calls a breakdown for a bar or three every few bars, the kick back with no drop
    name: 'drum and bass, the detector flipping every few bars, 174 BPM: five minutes a show, as with no breakdown', bpm: 174, beats: 1000,
    script: (function (): Ev[] {
      const out: Ev[] = [];
      for (let b = 40; b < 990; b += 20 + (b % 3) * 4) { out.push([b, 'bd']); out.push([b + 4 + (b % 5), 'kick']); }
      return out;
    })(),
    expect: function (segs) { assert.ok(segs.length <= 2, 'at most one hand-over: ' + segs.map(function (s) { return s.name + ' ' + s.from.toFixed(0); }).join(', ')); },
  },
  {
    // a breakdown 34 beats after a drop, then another drop: the same show, and its 32 bars count from the last drop
    name: 'a breakdown soon after a drop, 130 BPM', bpm: 130, beats: 590,
    script: [[134, 'bd'], [256, 'drop'], [290, 'bd'], [400, 'drop']],
    expect: function (segs, rec) { handsOver(rec, [560]); },
  },
  {
    name: 'a breakdown called off, 126 BPM: the same show', bpm: 126, beats: 330,
    script: [[134, 'bd'], [164, 'kick']],
    expect: function (segs, rec) { handsOver(rec, []); },
  },
  {
    // no microphone at all: nothing is heard, the beat clock runs at the default tempo
    name: 'no signal at all, 124 BPM', bpm: 124, beats: Math.ceil((2.3 * MAX_SCENE_SEC) * 124 / 60), signal: false,
    script: [],
    expect: function (segs, rec) {
      // five minutes (620 beats) and the outro from the next phrase line; twice
      assert.equal(segs.length, 3, 'two hand-overs');
      assert.ok(Math.abs(rec.changes[0] - 640) < 0.1, 'the first at ' + rec.changes[0].toFixed(1));
    },
  },
];

for (const row of ROWS) {
  test('how long a show stays: ' + row.name, function () {
    for (let trial = 0; trial < 4; trial++) {
      const rec = run(row);
      invariants(row, rec);
      row.expect(rec.segs, rec);
    }
  });
}
