// How long a show stays, over rows of what the detector says (a few minutes each, at 60 frames a second).
// Each row is the detector's output as a script (a breakdown begins, the kick is back, a drop), and states
// the timeline of shows it must give. The invariants (I1 to I6 of bead al-toh) are checked on every row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Director, MAX_SCENE_SEC } from '../src/visualizer/director';
import { Kind, Scene } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';

const MIN = 64;        // a show stays at least 16 bars
const DROP_MIN = 16;   // a real drop may cut after 4 bars
const KICK_GRACE = 16; // no rest show on screen once the kick has been back this long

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
    d.update(a);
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
  return { segs, starts, drops };
}

/** The invariants, on any row. `bdAt(beat)` is the detector's breakdown flag. */
function invariants(row: Row, rec: Rec): void {
  const evs = row.script.slice().sort(function (x, y) { return x[0] - y[0]; });
  function bdAt(b: number): boolean { let v = false; for (const e of evs) { if (e[0] > b) break; v = e[1] === 'bd'; } return v; }
  /** Beats since the kick came back (0 in a breakdown; from the start when no breakdown came before). */
  function kickFor(b: number): number {
    if (bdAt(b)) return 0;
    let since = 0;
    for (const e of evs) { if (e[0] > b) break; if (e[1] !== 'bd') since = e[0]; }
    return b - since;
  }
  const segs = rec.segs;
  // A show's tenure: from when it took the screen, where going back to it (A B A) does not restart it
  const tenure: number[] = segs.map(function (x) { return x.from; });
  for (let i = 2; i < segs.length; i++) if (segs[i].name === segs[i - 2].name) tenure[i] = tenure[i - 2];
  // I1, I2: a show that holds the screen is not replaced by a different one before MIN beats, except by a real
  // drop at DROP_MIN beats or more, by the kick coming back on a rest show, or by going back to the show before
  for (let i = 1; i < segs.length - 1; i++) {
    const prev = segs[i - 1], seg = segs[i], next = segs[i + 1];
    const len = next.from - tenure[i];
    if (len >= MIN) continue;
    const back = next.name === prev.name;                                 // going back (I3)
    const dropCut = rec.drops.some(function (b) { return Math.abs(b - next.from) <= 1; });
    const kickBack = seg.kind === 'break' && !bdAt(next.from);           // I4
    const fromBreakdown = seg.kind === 'break';                           // a rest show the drop ends
    assert.ok(back || kickBack || (dropCut && (len >= DROP_MIN || fromBreakdown)),
      row.name + ': ' + seg.name + ' held the screen only ' + len.toFixed(1) + ' beats (from beat ' + tenure[i].toFixed(1) + ') before ' + next.name);
  }
  // I2: a real drop at DROP_MIN beats or more into the show on screen lands a new peak show on its kick, done in a beat
  for (const b of rec.drops) {
    const seg = segs.filter(function (x) { return x.from <= b && x.to >= b - 1e-6; })[0];
    const after = segs.filter(function (x) { return x.from > b - 1e-6 && x.from <= b + 1; })[0];
    const into = seg ? b - seg.from : 0;
    if (seg && (into >= DROP_MIN || seg.kind === 'break')) {
      assert.ok(after && after.kind !== 'break', row.name + ': the drop at beat ' + b.toFixed(1) + ' (' + into.toFixed(1) + ' beats into ' + seg.name + ') brought no new peak show within a beat');
    }
  }
  // I4: no rest show on screen once the kick has been back KICK_GRACE beats
  for (const seg of segs) {
    if (seg.kind !== 'break') continue;
    for (let b = seg.from; b <= seg.to; b += 0.25) {
      assert.ok(kickFor(b) <= KICK_GRACE + 0.5, row.name + ': rest show ' + seg.name + ' on screen at beat ' + b.toFixed(1) + ', ' + kickFor(b).toFixed(1) + ' beats after the kick came back');
    }
  }
  // I5: a breakdown inside a peak show's first MIN beats does not move it to a rest show before MIN beats
  for (let i = 1; i < segs.length - 1; i++) {
    const seg = segs[i], next = segs[i + 1];
    if (seg.kind === 'break' || next.kind !== 'break' || next.name === segs[i - 1].name) continue;
    const len = next.from - tenure[i];
    assert.ok(len >= MIN, row.name + ': peak show ' + seg.name + ' gave way to a rest show after ' + len.toFixed(1) + ' beats');
  }
}

/** How many different shows held the screen between two beats. */
function distinct(segs: Seg[], from: number, to: number): string[] {
  const names: string[] = [];
  segs.forEach(function (s) { if (s.to > from && s.from < to && names.indexOf(s.name) < 0) names.push(s.name); });
  return names;
}
function kinds(segs: Seg[]): string { return segs.map(function (s) { return s.kind === 'break' ? 'R' : 'P'; }).join(''); }

const ROWS: Row[] = [
  {
    // groove 32 bars, a 32-bar breakdown (the detector calls it 3 s in), the drop; groove, a 16-bar breakdown, the drop
    name: 'a clean track, 126 BPM', bpm: 126, beats: 560,
    script: [[134, 'bd'], [256, 'drop'], [390, 'bd'], [448, 'drop']],
    expect: function (segs) {
      assert.equal(kinds(segs).replace(/^R/, ''), 'PRPRP', 'the shows: ' + kinds(segs));
      const p2 = segs.filter(function (s) { return s.from >= 255 && s.kind === 'peak'; })[0];
      assert.ok(p2.from <= 257, 'a new peak show on the drop at 256, by beat ' + p2.from.toFixed(2));
    },
  },
  {
    name: 'a short 8-bar breakdown with a drop, 132 BPM', bpm: 132, beats: 300,
    script: [[135, 'bd'], [160, 'drop']],
    expect: function (segs) {
      assert.equal(kinds(segs).replace(/^R/, ''), 'PRP', 'the shows: ' + kinds(segs));
      assert.ok(segs[segs.length - 1].from <= 161, 'a new peak show on the drop');
    },
  },
  {
    // inside one breakdown the detector flips four times, then the drop
    name: 'the four-flips case, 128 BPM', bpm: 128, beats: 330,
    script: [[134, 'bd'], [141, 'kick'], [147, 'bd'], [158, 'kick'], [164, 'bd'], [171, 'kick'], [177, 'bd'], [186, 'kick'], [193, 'bd'], [256, 'drop']],
    expect: function (segs) {
      const during = distinct(segs, 130, 255);
      assert.ok(during.length <= 2, 'no parade inside the breakdown: ' + during.join(' '));
      assert.ok(segs[segs.length - 1].from <= 257 && segs[segs.length - 1].kind === 'peak', 'a new peak show on the drop');
    },
  },
  {
    // the bass is filtered out for two bars: the detector calls a breakdown 3 s in, the kick is back 0.8 s later
    name: 'a filter dip of two bars, 126 BPM', bpm: 126, beats: 260,
    script: [[134, 'bd'], [136, 'kick']],
    expect: function (segs) {
      assert.equal(distinct(segs, 100, 260).length, 1, 'the show plays on through the dip: ' + distinct(segs, 100, 260).join(' '));
    },
  },
  {
    // a lone hit 8 bars into a long breakdown: the detector takes it for a drop, then the breakdown is back 7 beats later
    name: 'a lone hit in a breakdown, 128 BPM', bpm: 128, beats: 420,
    script: [[134, 'bd'], [166, 'drop'], [173, 'bd'], [320, 'drop']],
    expect: function (segs) {
      const rest = segs.filter(function (s) { return s.kind === 'break' && s.from > 100 && s.from < 320; }).map(function (s) { return s.name; });
      assert.ok(rest.every(function (n) { return n === rest[0]; }), 'the breakdown keeps its one rest show: ' + rest.join(' '));
      assert.ok(segs[segs.length - 1].from <= 321 && segs[segs.length - 1].kind === 'peak', 'a new peak show on the real drop');
    },
  },
  {
    // the DJ stops for a minute (nothing heard: the detector calls a breakdown), then the next track drops
    name: 'a DJ\'s quiet minute, 128 BPM', bpm: 128, beats: 420,
    script: [[134, 'bd'], [256, 'drop']],
    expect: function (segs) {
      assert.equal(kinds(segs).replace(/^R/, ''), 'PRP', 'the shows: ' + kinds(segs));
    },
  },
  {
    // drum and bass: the detector calls a breakdown for a bar or three every few bars, the kick back with no drop
    name: 'drum and bass, the detector flipping every few bars, 174 BPM', bpm: 174, beats: 870,
    script: (function (): Ev[] {
      const out: Ev[] = [];
      for (let b = 40; b < 860; b += 20 + (b % 3) * 4) { out.push([b, 'bd']); out.push([b + 4 + (b % 5), 'kick']); }
      return out;
    })(),
    expect: function (segs) {
      // the kick is in most of the time: a peak show at least MIN beats each, rest shows only briefly
      const peaks = distinct(segs.filter(function (s) { return s.kind === 'peak'; }), 0, 870);
      assert.ok(peaks.length <= 3, 'few peak shows: ' + peaks.join(' '));
      assert.ok(distinct(segs, 0, 870).length <= 5, 'few shows in all: ' + distinct(segs, 0, 870).join(' '));
    },
  },
  {
    // a breakdown 34 beats after a drop: the new show stays its 16 bars, then the slow change; then the drop
    name: 'a breakdown soon after a drop, 130 BPM', bpm: 130, beats: 470,
    script: [[134, 'bd'], [256, 'drop'], [290, 'bd'], [400, 'drop']],
    expect: function (segs) {
      const p2 = segs.filter(function (s) { return s.from >= 255 && s.from <= 257; })[0];
      assert.ok(p2 && p2.kind === 'peak', 'a peak show on the drop at 256');
      assert.ok(p2.to >= 256 + MIN, p2.name + ' stays at least ' + MIN + ' beats: to ' + p2.to.toFixed(1));
      assert.equal(kinds(segs).replace(/^R/, ''), 'PRPRP', 'the shows: ' + kinds(segs));
    },
  },
  {
    // the rest show has fully come in when the kick is back with no drop: back to the show it was leaving
    name: 'a breakdown called off after its rest show came in, 126 BPM', bpm: 126, beats: 330,
    script: [[134, 'bd'], [164, 'kick']],
    expect: function (segs) {
      const before = segs.filter(function (s) { return s.from < 134 && s.to >= 133; })[0];
      const after = segs.filter(function (s) { return s.from > 164; });
      assert.ok(after.length >= 1 && after[0].from <= 164 + KICK_GRACE, 'a peak show within ' + KICK_GRACE + ' beats of the kick');
      assert.equal(after[0].name, before.name, 'it is the show the breakdown was leaving, not a new one');
    },
  },
  {
    // no microphone at all: nothing is heard, the beat clock runs at the default tempo
    name: 'no signal at all, 124 BPM', bpm: 124, beats: Math.ceil((2.2 * MAX_SCENE_SEC) * 124 / 60), signal: false,
    script: [],
    expect: function (segs) {
      const first = segs.filter(function (s) { return s.kind === 'peak'; })[0];
      assert.ok(first.from <= KICK_GRACE, 'a peak show within ' + KICK_GRACE + ' beats: ' + first.from.toFixed(1));
      // then it moves on at a phrase after MAX_SCENE_SEC, twice, starting and ending on a bar line
      const later = segs.filter(function (s) { return s.from > first.from + 1; });
      assert.equal(later.length, 2, 'two changes after the longest a show plays: ' + later.map(function (s) { return s.name + '@' + s.from.toFixed(1); }).join(' '));
    },
  },
];

for (const row of ROWS) {
  test('how long a show stays: ' + row.name, function () {
    for (let trial = 0; trial < 12; trial++) {
      const rec = run(row);
      invariants(row, rec);
      row.expect(rec.segs, rec);
    }
  });
}
