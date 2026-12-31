// Sign: the sign's dots are the firmware's (its two fonts and its invaders, byte for byte), its text reads the
// right way round from every camera of the show, its figures keep to the music's clock, and update() never throws
// and keeps every uniform finite whatever the page feeds it.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  COLS, COUNT_BEATS, COUNT_FROM, DOT_COL, DOT_ROW, ENEMY1, FIG, FONT_CHONK, FONT_STD, FUR_SAG, FurMotion, GEOM, GROWN, ICON_W, RESP_DT, RESP_N,
  ROWS, ROW_PITCH, Sign, SignPixels, THANKS, WAY, WORDS, countAt, divesIn, dotPosition, figureFor, glyphColumn, glyphDot, intoDot,
  logoDots, placeIn, signHue, textWidth, totemPose, wayFor, wideDot, yearSaid,
} from '../src/visualizer/scenes/sign';
import { AT_REST, Colors, Frame, Moment, PALETTES, updateShared } from '../src/visualizer/scene';
import { CHAPTERS, Chapter, STORY_AT_REST, Story } from '../src/visualizer/story';

/** A word as the sign draws it: one row of '#' and '.' per LED row. */
function art(word: string, font: typeof FONT_STD): string[] {
  const px = new SignPixels();
  px.clear();
  px.text(word, font, 0, 99, function (_ci, col, row) { px.dot(col, row, 1, 1, 1); });
  const w = textWidth(word, font);
  const out: string[] = [];
  for (let r = 0; r < ROWS; r++) {
    let s = '';
    for (let c = 0; c < w; c++) s += px.data[(r * COLS + c) * 4] > 0 ? '#' : '.';
    out.push(s);
  }
  return out;
}

test('Sign: the fonts are the firmware\'s, byte for byte (APHEX in both, as the real sign lights it)', function () {
  assert.equal(FONT_STD.cols.length, 95 * 5);
  assert.equal(FONT_CHONK.cols.length, 95 * 8);
  assert.deepEqual(art('APHEX', FONT_STD), [
    '.###..####..#...#.#####.#...#',
    '#...#.#...#.#...#.#.....#...#',
    '#...#.#...#.#...#.#......#.#.',
    '#...#.####..#####.####....#..',
    '#####.#.....#...#.#......#.#.',
    '#...#.#.....#...#.#.....#...#',
    '#...#.#.....#...#.#####.#...#',
  ]);
  assert.deepEqual(art('APHEX', FONT_CHONK), [
    '#######..#######..##...##..#######..##...##.',
    '#######..#######..##...##..#######..##...##.',
    '##...##..##...##..##...##..##.......###.###.',
    '#######..#######..#######..#######...#####..',
    '#######..#######..#######..##.......###.###.',
    '##...##..##.......##...##..#######..##...##.',
    '##...##..##.......##...##..#######..##...##.',
  ]);
  // anything outside the firmware's table draws as '?'
  for (let i = 0; i < 5; i++) assert.equal(glyphColumn(FONT_STD, 0x2603, i), glyphColumn(FONT_STD, 63, i));
  // the invader (Icons.h ENEMY1, its open frame)
  const rows: string[] = [];
  for (let r = 0; r < ROWS; r++) {
    let s = '';
    for (let c = 0; c < ICON_W; c++) s += (ENEMY1[c] >> (7 - r)) & 1 ? '#' : '.';
    rows.push(s);
  }
  assert.deepEqual(rows, ['.##########.', '############', '###..##..###', '############', '..###..###..', '.##..##..##.', '..##....##..']);
});

function audio(o: Record<string, unknown>): Frame['audio'] {
  return Object.assign({
    time: 0, dt: 0, bpm: 0, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0, beat: 0, kick: 0,
    bass: 0, mid: 0, high: 0, level: 0, intensity: 0, dropFlash: 0, micState: 'off', hasSignal: false, locked: false,
    confidence: 0, breakdown: false, onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false,
    onBreakdown: false,
  }, o) as Frame['audio'];
}
const colors: Colors = { a: new THREE.Color(1, 0.3, 0.85), b: new THREE.Color(0.02, 0.8, 1), c: new THREE.Color(0.15, 0, 1) };

/** A track's chapters, each with its length in beats (the last one goes on for ever). */
type Track = Array<[Chapter, number]>;

/** The story at `beatsIn` of a chapter; `len` its length and `toDrop` the beats to the next drop where they are known. */
function told(chapter: Chapter, beatsIn: number, last: Chapter | null, len: number | null = null, toDrop: number | null = null, drops = chapter === 'drop' || chapter === 'peak' ? 1 : 0): Story {
  return {
    chapter, p: len === null ? 1 - Math.exp(-beatsIn / 40) : Math.min(1, beatsIn / len), beatsIn, beatsLeft: len === null ? null : Math.max(0, len - beatsIn),
    toDrop, toBreak: null, drops, vocal: 0, source: len === null ? 'microphone' : 'decks', entered: chapter !== last, from: last,
  };
}
/** Where beat b of a track is: from the decks every length is known; from the microphone none, and no drop ahead. */
function storyOf(track: Track, b: number, last: Chapter | null, mic = false): Story {
  let at = 0, i = 0, drops = track[0][0] === 'drop' || track[0][0] === 'peak' ? 1 : 0;
  while (i < track.length - 1 && b >= at + track[i][1]) { at += track[i][1]; i++; if (track[i][0] === 'drop') drops++; }
  let toDrop: number | null = null, end = at;
  for (let j = i; j < track.length - 1 && toDrop === null; j++) { end += track[j][1]; if (track[j + 1][0] === 'drop') toDrop = end - b; }
  const len = mic || track[i][1] > 1e8 ? null : track[i][1];
  const story = told(track[i][0], b - at, last, len, mic ? null : toDrop, drops);
  if (!mic && i < track.length - 1 && track[i][0] === 'build' && track[i + 1][0] === 'breakdown') story.toBreak = at + track[i][1] - b;
  return story;
}

interface Run { frames: number; dives: number; diveStarts: number[]; diveFrames: number; maxStep: number; bad: string | null }
interface PlayOpts {
  v0?: number; track?: Track; mic?: boolean; from?: number; dt?: (n: number) => number; pull?: number; palette?: Colors; finiteEvery?: number;
  each?: (s: Sign, beat: number, story: Story, f: Frame) => void;
}

/** Plays the scene on a clock: 126 BPM, phrases bumping the variant, through a track's chapters (a peak unless asked). */
function play(s: Sign, secs: number, opts: PlayOpts = {}): Run {
  s.enter();
  const track = opts.track || [['peak', 1e9]];
  let beat = opts.from || 0, t = 0, variant = opts.v0 || 0, lastInt = Math.floor(beat) - 1, origin = 0, last: Chapter | null = null;
  const run: Run = { frames: 0, dives: 0, diveStarts: [], diveFrames: 0, maxStep: 0, bad: null };
  const prev = new THREE.Vector3();
  let had = false, was = false;
  const n = Math.round(secs * 60);
  for (let i = 0; i < n; i++) {
    const dt = opts.dt ? opts.dt(i) : 1 / 60;
    t += dt;
    // the engine's clock is pulled back (or pushed on) a little while the kicks lag (or lead): audio.ts's step
    if (i > 0) beat += dt * 126 / 60 - (opts.pull || 0) * dt;
    const story = storyOf(track, beat, last, opts.mic);
    const onDrop = story.chapter === 'drop' && story.entered;
    if (onDrop) { origin = Math.round(beat - story.beatsIn); lastInt = origin - 1; }
    last = story.chapter;
    const bi = Math.floor(beat);
    const onBeat = bi > lastInt;
    if (onBeat) lastInt = bi;
    const rel = Math.floor(beat - origin);
    const onPhrase = onBeat && ((rel % 16) + 16) % 16 === 0 && i > 0;
    if (onPhrase) variant++;
    const ph = beat - bi, bd = story.chapter === 'breakdown' || story.chapter === 'build';
    const a = audio({
      time: t, dt, bpm: 126, beatPos: beat, beatPhase: ph, beatIndex: rel, beatInBar: ((rel % 4) + 4) % 4,
      barPhase: ((((rel % 4) + 4) % 4) + ph) / 4, beat: Math.exp(-ph * 5), kick: bd ? 0 : Math.exp(-ph * 4),
      bass: bd ? 0.2 : 0.8, mid: 0.5, high: 0.4, intensity: bd ? 0.2 : 0.85, dropFlash: onDrop ? 1 : 0, breakdown: bd,
      onBeat, onBar: onBeat && rel % 4 === 0, onPhrase, onDrop,
    });
    const f = Object.assign({ audio: a, t, beats: beat, travel: beat, dt, colors: opts.palette || colors, variant, story }, AT_REST) as Frame;
    updateShared(f);
    s.update(f);
    run.frames++;
    const diving = (s as unknown as { diving: boolean }).diving;
    if (diving) run.diveFrames++;
    if (diving && !was) { run.dives++; run.diveStarts.push(beat); }
    was = diving;
    const vis = (s as unknown as { world: THREE.Group }).world.visible;
    if (had && vis && dt > 0 && dt < 0.05 && !onDrop) run.maxStep = Math.max(run.maxStep, prev.distanceTo(s.camera.position) / dt);
    had = vis;
    prev.copy(s.camera.position);
    if (opts.each) opts.each(s, beat, story, f);
    if (!run.bad && i % (opts.finiteEvery || 1) === 0) { const bad = nonFinite(s); if (bad) run.bad = bad + ' at beat ' + beat.toFixed(2) + ' (' + story.chapter + ')'; }
  }
  return run;
}

function nonFinite(s: Sign): string | null {
  const bad: string[] = [];
  const take = (x: unknown, out: number[]): void => {
    if (typeof x === 'number') out.push(x);
    else if (x instanceof THREE.Vector3) out.push(x.x, x.y, x.z);
    else if (x instanceof THREE.Vector4) out.push(x.x, x.y, x.z, x.w);
    else if (x instanceof THREE.Vector2) out.push(x.x, x.y);
    else if (x instanceof THREE.Color) out.push(x.r, x.g, x.b);
    else if (x instanceof THREE.Matrix4 || x instanceof THREE.Matrix3) out.push(...x.elements);
    else if (Array.isArray(x)) x.forEach(function (y) { take(y, out); });
  };
  s.scene.traverse(function (o) {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial;
    if (!(m instanceof THREE.ShaderMaterial)) return;
    for (const k of Object.keys(m.uniforms)) {
      const nums: number[] = [];
      take(m.uniforms[k].value, nums);
      if (nums.some(function (x) { return !isFinite(x); })) bad.push(k);
    }
  });
  const c = s.camera;
  if (![c.position.x, c.position.y, c.position.z, c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w, c.fov, c.near].every(isFinite)) bad.push('camera');
  return bad.length ? bad.join(',') : null;
}

test('Sign update(): no audio at all, a bpm of 0 and a dt of 0 never throw and keep every uniform finite', function () {
  const s = new Sign();
  s.enter();
  for (let i = 0; i < 10; i++) {
    const f: Frame = { audio: audio({}), t: 0, beats: 0, travel: 0, dt: 0, colors, variant: 0, story: STORY_AT_REST };
    updateShared(f);
    s.update(f);
  }
  assert.equal(nonFinite(s), null);
  s.resize(1, 1);
  s.resize(3840, 2160);
});

// ---------------------------------------------------------------------------------------------------------
// The story: the sign and its crowd through a track's chapters. A chapter is a state that can hold for minutes; any
// can follow any other on any frame; the drop's word fills the frame; nothing flashes faster than the beat.

/** A whole track with two breakdowns, as the decks tell it. */
const TRACK: Track = [['intro', 32], ['groove', 60], ['breakdown', 72], ['build', 32], ['drop', 16], ['peak', 48], ['breakdown', 40], ['build', 16], ['drop', 16], ['peak', 80], ['outro', 1e9]];

type Story1 = {
  hue: number; diving: boolean; diveB: number; divePhrase: number; world: THREE.Group; totem: THREE.Group; tunnelShown: boolean; figureOn: boolean;
  u: Record<string, { value: number & THREE.Vector4 & THREE.Vector3 & THREE.Color }>;
};
const guts = function (s: Sign): Story1 { return s as unknown as Story1; };
/** The sum of the dots' light, 0 (dark) up. */
function lightOf(s: Sign): number { let x = 0; const d = s.pixels.data; for (let i = 0; i < d.length; i += 4) x += Math.max(d[i], d[i + 1], d[i + 2]); return x; }
function isLit(s: Sign, col: number, row: number): boolean { const o = (row * COLS + col) * 4, d = s.pixels.data; return d[o] + d[o + 1] + d[o + 2] > 0.3; }

test('Sign: the word list holds the one word; every phrase of every chapter has its way, and a figure only takes a phrase\'s last bar', function () {
  assert.deepEqual(WORDS, ['APHEX']);
  for (const c of CHAPTERS) {
    for (let k = 0; k < 64; k++) {
      const way = wayFor(c, k), fig = figureFor(c, k);
      assert.ok(way >= 0 && way <= WAY.YEAR, c + ' ' + k + ': a way');
      assert.ok(fig >= 0 && fig <= FIG.HEARTS, c + ' ' + k + ': a figure');
      if (divesIn(c, k)) { assert.equal(way, WAY.SLAM); assert.equal(fig, FIG.NONE); }
    }
  }
  // the dive belongs to the time after the drop; before it only a groove past its seventh phrase has one
  assert.deepEqual([0, 1, 2, 3, 4, 5].filter(function (k) { return divesIn('peak', k); }), [1, 5]);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 15].filter(function (k) { return divesIn('groove', k); }), [7, 15]);
  for (const c of ['intro', 'breakdown', 'build', 'drop', 'outro'] as Chapter[]) for (let k = 0; k < 40; k++) assert.equal(divesIn(c, k), false);
});

test('Sign: a whole track from the decks and one from the microphone, with stalls and frames of dt 0: finite, dives on their phrase\'s one, the camera never faster than a rush but for the drop\'s cut', function () {
  for (const mic of [false, true]) {
    const s = new Sign();
    const r = play(s, 260, { track: TRACK, mic, dt: function (n) { return n % 1201 === 600 ? 0.5 : n % 97 === 50 ? 0 : 1 / 60; } });
    assert.equal(r.bad, null);
    assert.equal(r.dives, 2, 'one dive after each drop');
    for (const b of r.diveStarts) assert.ok(Math.abs(b - Math.round(b)) < 0.05, 'dive at beat ' + b);
    assert.ok(r.diveFrames / r.frames < 1 / 3, 'share in dives ' + (r.diveFrames / r.frames).toFixed(3));
    assert.ok(r.maxStep < 12, 'camera speed ' + r.maxStep.toFixed(2) + ' m/s');
  }
});

test('Sign: any chapter can follow any other on any frame, also out of the middle of a dive: finite, the sign in the picture, the camera above the field, and it glides there (into the drop it cuts)', function () {
  const bad: string[] = [];
  let pairs = 0;
  for (const from of CHAPTERS) for (const to of CHAPTERS) {
    if (from === to) continue;
    // 22.3 beats in: after a drop that is inside the dive, the festival not drawn at all
    for (const [stay, into] of [[22.3, 0], [5.6, 37.4]]) {
      pairs++;
      const s = new Sign();
      const what = from + ' to ' + to + ' at ' + into;
      let prevPos: THREE.Vector3 | null = null, prevVis = false, last: Chapter | null = null;
      s.enter();
      for (let k = 0; k < 420; k++) {
        const b = 0.2 + k * 0.035, back = 6 * (b < 1 ? 0 : 0), left = b >= 4;
        const beat = b + 40 + back;
        const inTo = into + b - 4;
        const st = left ? told(to, inTo, last, 64, to === 'build' ? Math.max(0, 64 - inTo) : null, to === 'drop' || to === 'peak' ? 1 : from === 'peak' || from === 'drop' ? 1 : 0)
          : told(from, stay - 4 + b, last, 64, null);
        last = st.chapter;
        const bi = Math.floor(beat), ph = beat - bi;
        const a = audio({ time: 5 + k / 60, dt: 1 / 60, bpm: 126, beatPos: beat, beatPhase: ph, beatIndex: bi, beatInBar: bi % 4, barPhase: ((bi % 4) + ph) / 4, kick: Math.exp(-ph * 4), bass: 0.6, mid: 0.4, high: 0.4, intensity: 0.8 });
        const f = Object.assign({ audio: a, t: k / 60, beats: b, travel: b, dt: 1 / 60, colors, variant: Math.floor(beat / 16), story: st }, AT_REST) as Frame;
        updateShared(f);
        s.update(f);
        const nf = nonFinite(s);
        if (nf) { bad.push(what + ': ' + nf + ' at frame ' + k); break; }
        const g = guts(s), vis = g.world.visible, fld = g.u.uFld.value as THREE.Vector4;
        if (vis && !g.tunnelShown) {
          const high = (s.camera.position.y - fld.y) * fld.w;
          if (high < 1.4) { bad.push(what + ': the camera ' + high.toFixed(2) + ' m over the ground at frame ' + k); break; }
          const step = prevPos && prevVis ? prevPos.distanceTo(s.camera.position) : 0;
          if (step > 0.2 && !(to === 'drop' && st.entered)) { bad.push(what + ': the camera steps ' + step.toFixed(2) + ' m at frame ' + k); break; }
        }
        prevPos = s.camera.position.clone(); prevVis = vis && !g.tunnelShown;
      }
      // settled in its new chapter: the sign's middle in the picture, the drawing on
      const g = guts(s);
      if (!g.diving) {
        s.camera.updateMatrixWorld(true);
        const c = new THREE.Vector3().setFromMatrixPosition(g.totem.matrixWorld).project(s.camera);
        if (!(Math.abs(c.x) < 0.8 && Math.abs(c.y) < 0.95 && c.z < 1)) bad.push(what + ': the sign at ' + c.x.toFixed(2) + ',' + c.y.toFixed(2));
        if (!g.world.visible) bad.push(what + ': nothing drawn');
      }
    }
  }
  assert.equal(pairs, 84);
  assert.deepEqual(bad.slice(0, 12), [], bad.length + ' of ' + pairs);
});

test('Sign: every chapter holds for four minutes: finite, never a dark sign for longer than a beat, the word the right way round, the sign in the picture', function () {
  for (const c of CHAPTERS) {
    const s = new Sign();
    let dark = 0, worst = 0, off = '';
    const m = new THREE.Vector3(), l = new THREE.Vector3(), rr = new THREE.Vector3(), tp = new THREE.Vector3(), bt = new THREE.Vector3();
    const r = play(s, 240, {
      track: [[c, 504]], from: 0, finiteEvery: 7,
      dt: function () { return 1 / 30; },
      each: function (sc, beat, st) {
        if (beat > 503) return;
        dark = lightOf(sc) < 4 && !(c === 'intro' && st.p < 0.04) ? dark + 1 : 0;
        worst = Math.max(worst, dark);
        const g = guts(sc);
        if (off || g.diving) return;
        const M = g.totem.matrixWorld, cam = sc.camera;
        m.setFromMatrixPosition(M).project(cam);
        l.set(-GEOM.WIN_X, 0, 0).applyMatrix4(M).project(cam); rr.set(GEOM.WIN_X, 0, 0).applyMatrix4(M).project(cam);
        tp.set(0, 0.05, 0).applyMatrix4(M).project(cam); bt.set(0, -0.05, 0).applyMatrix4(M).project(cam);
        const rx = rr.x - l.x, ry = rr.y - l.y, ux = tp.x - bt.x, uy = tp.y - bt.y;
        if (!(Math.abs(m.x) < 0.85 && Math.abs(m.y) < 0.98)) off = 'the sign at ' + m.x.toFixed(2) + ',' + m.y.toFixed(2) + ' at beat ' + beat.toFixed(1);
        else if (!(rx > 0 && rx * uy - ry * ux > 0)) off = 'mirrored at beat ' + beat.toFixed(1);
      },
    });
    assert.equal(r.bad, null, c);
    assert.equal(off, '', c + ': ' + off);
    assert.ok(worst <= 30 * 60 / 126, c + ': dark for ' + worst + ' frames of 30 a second');
  }
});

test('Sign: the intro switches the sign on dot by dot, new dots on every beat, until APHEX stands alone; the totem is lifted from among them to its place', function () {
  const s = new Sign();
  const lit: number[] = [], high: number[] = [], word = art('APHEX', FONT_CHONK);
  let end = '';
  play(s, 32 * 60 / 126 + 0.3, {
    track: [['intro', 32], ['groove', 1e9]],
    each: function (sc, beat, st) {
      if (st.chapter !== 'intro') return;
      const b = Math.floor(beat);
      let n = 0, sparks = 0;
      for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (isLit(sc, c, r)) { if (word[r][c - 8] === '#') n++; else sparks++; }
      assert.ok(sparks < 50, 'the other dots only spark: ' + sparks + ' at beat ' + beat.toFixed(2));
      if (beat % 1 > 0.8) { lit[b] = n; high[b] = guts(sc).totem.position.y; }
      if (b === 31 && beat % 1 > 0.9) { end = ''; for (let r = 0; r < ROWS; r++) for (let c = 8; c < 52; c++) end += isLit(sc, c, r) ? '#' : '.'; }
    },
  });
  for (let b = 1; b < 25; b++) assert.ok(lit[b] > lit[b - 1], 'beat ' + b + ': ' + lit[b] + ' of the word\'s dots, ' + lit[b - 1] + ' the beat before');
  assert.ok(lit[0] > 0 && lit[0] < 40, 'a handful on the first beat: ' + lit[0]);
  assert.equal(end, art('APHEX', FONT_CHONK).join(''), 'only the word at the end');
  assert.ok(high[31] - high[1] > 1.5, 'lifted by ' + (high[31] - high[1]).toFixed(2) + ' m');
  for (let b = 2; b < 32; b++) assert.ok(high[b] > high[b - 1] - 0.09, 'never dropped again (its bounce apart), beat ' + b);
});

/** The number the countdown shows (in wide figures, in the middle, three dark columns at least either side), or 0. */
function numberOn(s: Sign): number {
  for (let n = COUNT_FROM; n >= 1; n--) {
    const text = String(n), k = text.length > 1 ? 2 : 3, w = (text.length * 6 - 1) * k, x0 = Math.floor((COLS - w) / 2);
    let same = true;
    for (let i = 0; i < text.length && same; i++) for (let c = 0; c < 5 * k && same; c++) for (let r = 0; r < ROWS && same; r++) {
      if (glyphDot(FONT_STD, text.charCodeAt(i), Math.floor(c / k), r) !== isLit(s, x0 + i * 6 * k + c, r)) same = false;
    }
    for (let c = 1; c <= 3 && same; c++) for (let r = 0; r < ROWS && same; r++) if (isLit(s, x0 - c, r) || isLit(s, x0 + w - 1 + c, r)) same = false;
    if (same) return n;
  }
  return 0;
}

test('Sign: a build that falls into a breakdown shows its word whole at its end, no number and no dark', function () {
  for (const len of [16, 32]) {
    const s = new Sign(), track: Track = [['groove', 16], ['build', len], ['breakdown', 64], ['build', 32], ['drop', 16], ['peak', 1e9]];
    const own = s as unknown as { dark: number; drawRise: (word: string, k: number, beat: number, phase: number) => void }, draw = own.drawRise;
    let risen = 0, numbers = 0, dark = 0;
    own.drawRise = function (word, k, beat, phase) { risen = k; draw.call(s, word, k, beat, phase); };
    play(s, (16 + len - 0.1) * 60 / 126, { track, each: function (sign, _, story) {
      if (story.chapter !== 'build') return;
      if (numberOn(sign)) numbers++;
      dark = Math.max(dark, own.dark);
    } });
    assert.ok(numbers === 0 && dark < 0.01, len + ' beats: ' + numbers + ' frames with a number, dark ' + dark);
    assert.ok(risen > 0.95, len + ' beats: it has risen ' + risen + ' of its way');
  }
});

test('Sign: a build that falls counts down to no drop, also where one comes 16 beats after it', function () {
  const s = new Sign(), own = s as unknown as { counted: number };
  let numbers = 0, counted = 0;
  play(s, 31.9 * 60 / 126, { track: [['groove', 16], ['build', 16], ['breakdown', 16], ['drop', 16], ['peak', 1e9]], each: function (sign, _, story) {
    if (story.chapter !== 'build') return;
    if (numberOn(sign)) numbers++;
    counted = Math.max(counted, own.counted);
  } });
  assert.ok(numbers === 0 && counted < 0.01, numbers + ' frames with a number, ' + counted.toFixed(2) + ' of the way to it');
});

test('Sign: with the drop\'s beat known a build counts down to it from ten, two beats a number, and goes dark for the last half beat; unknown, it shows a rise and no number', function () {
  // (beats to the drop, how far into the beat; the clocks a little apart in the last three: it still turns on the kick)
  assert.deepEqual(([[null, 0], [0, 0], [0.1, 0.9], [2, 0], [2.1, 0.9], [19, 0], [20, 0], [20.1, 0.9], [64, 0], [18.1, 0], [17.9, 0], [18.05, 0.99]] as Array<[number | null, number]>).map(function (x) { return countAt(x[0], x[1]); }), [0, 0, 1, 1, 2, 10, 10, 0, 0, 9, 9, 10]);
  for (const len of [16, 32, 64]) {
    const s = new Sign();
    const seen: Array<[number, number]> = [];
    let breath = 1e9, before = 0;
    play(s, (len + 1) * 60 / 126, {
      track: [['build', len], ['drop', 16], ['peak', 1e9]],
      each: function (sc, _b, st) {
        if (st.chapter !== 'build') return;
        const n = numberOn(sc);
        if (n > 0 && (!seen.length || seen[seen.length - 1][0] !== n)) seen.push([n, st.toDrop as number]);
        if ((st.toDrop as number) < 0.3) breath = Math.min(breath, lightOf(sc)); else if ((st.toDrop as number) < 1.9) before = Math.max(before, lightOf(sc));
      },
    });
    const first = Math.min(COUNT_FROM, len / COUNT_BEATS), want: number[] = [];
    for (let n = first; n >= 1; n--) want.push(n);
    assert.deepEqual(seen.map(function (x) { return x[0]; }), want, 'a build of ' + len + ' beats');
    for (const [n, left] of seen) if (n < first) assert.ok(Math.abs(left - n * COUNT_BEATS) < 0.05, n + ' comes ' + left.toFixed(2) + ' beats before the drop');
    assert.ok(breath < before * 0.15, 'the held breath: ' + breath.toFixed(1) + ' of ' + before.toFixed(1));
  }
  const s = new Sign();
  const level: number[] = [0, 0, 0, 0, 0, 0, 0];
  play(s, 56 * 60 / 126 - 0.05, { track: [['build', 1e9]], each: function (sc, beat) { assert.equal(numberOn(sc), 0, 'no number at beat ' + beat); level[Math.floor(beat / 8)] += lightOf(sc) / 229; } });
  for (let i = 1; i < level.length; i++) assert.ok(level[i] > level[i - 1], 'the rise goes on: ' + level.map(function (x) { return x.toFixed(0); }).join(','));
});

test('Sign: on the drop\'s first beat APHEX stands in white from edge to edge of the side, across the whole frame, from any chapter; then the sign grows over the field and stays grown until the outro', function () {
  for (const before of ['build', 'breakdown', 'groove', 'intro', 'outro'] as Chapter[]) {
    const s = new Sign();
    let checked = 0;
    const size: number[] = [];
    play(s, 40 * 60 / 126, {
      track: [[before, 8], ['drop', 16], ['peak', 1e9]],
      each: function (sc, _b, st) {
        const g = guts(sc), cam = sc.camera;
        if (st.chapter !== 'drop') { if (st.chapter === before) size[0] = (g.u.uFld.value as THREE.Vector4).w; return; }
        size[Math.floor(st.beatsIn) + 1] = (g.u.uFld.value as THREE.Vector4).w;
        if (st.beatsIn > 1.5) return;
        checked++;
        const M = g.totem.matrixWorld;
        const a = dotPosition(0, 3, new THREE.Vector3()).applyMatrix4(M).project(cam), z = dotPosition(58, 3, new THREE.Vector3()).applyMatrix4(M).project(cam);
        assert.ok(z.x - a.x > 1.6 && z.x - a.x < 2.1, before + ': the word is ' + ((z.x - a.x) / 2).toFixed(2) + ' of the frame wide');
        assert.ok(Math.abs(a.x + z.x) < 0.3, before + ': in the middle');
        for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (wideDot('APHEX', c, r)) {
          const o = (r * COLS + c) * 4, d = sc.pixels.data;
          assert.ok(d[o] > 0.85 && Math.abs(d[o] - d[o + 1]) < 0.02 && Math.abs(d[o] - d[o + 2]) < 0.02, before + ': white at ' + c + ',' + r);
        }
      },
    });
    assert.ok(checked > 30, 'frames checked: ' + checked);
    assert.ok(size[0] < 1.01, before + ': in the hand before it: ' + size[0]);
    assert.ok(Math.abs(size[8] - GROWN[1]) < 1e-6 && size[2] > size[1] && size[3] > size[2], before + ': grown over the first beats: ' + size.slice(0, 9).map(function (x) { return x.toFixed(1); }).join(','));
  }
  // the wide word is the fat one, stretched: five letters of eleven columns, a dark one between
  const rows: string[] = [];
  for (let r = 0; r < ROWS; r++) { let line = ''; for (let c = 0; c < COLS; c++) line += wideDot('APHEX', c, r) ? '#' : '.'; rows.push(line); }
  assert.ok(rows[0].startsWith('###########.###########.'), rows[0]);
  assert.ok(rows.every(function (x) { return x[11] === '.' && x[23] === '.' && x[35] === '.' && x[47] === '.' && x[59] === '.'; }));
  // the second drop's sign is bigger than the first's, and the outro's is back in the hand
  const s = new Sign(), at: Record<string, number> = {};
  play(s, 250 * 60 / 126, { track: [['drop', 16], ['peak', 48], ['breakdown', 32], ['build', 16], ['drop', 16], ['peak', 48], ['outro', 1e9]],
    each: function (sc, _b, st) { at[st.chapter + st.drops] = (guts(sc).u.uFld.value as THREE.Vector4).w; } });
  assert.ok(Math.abs(at.peak1 - GROWN[1]) < 1e-6 && Math.abs(at.breakdown1 - GROWN[1]) < 1e-6 && Math.abs(at.peak2 - GROWN[2]) < 1e-6 && Math.abs(at.outro2 - 1) < 1e-6, JSON.stringify(at));
});

test('Sign: the outro says THANK YOU, then the year (the last digit turning over from the old one), and never goes dark; the year is the coming one in December', function () {
  assert.equal(yearSaid(new Date(2026, 11, 31)), 2027);
  assert.equal(yearSaid(new Date(2027, 0, 1, 1)), 2027);
  assert.equal(THANKS, 'THANK YOU');
  assert.ok(textWidth(THANKS, FONT_STD) <= COLS, 'it fits a side');
  const s = new Sign();
  const read = function (text: string, font: typeof FONT_STD): boolean {
    const x0 = Math.floor((COLS - textWidth(text, font)) / 2);
    for (let i = 0; i < text.length; i++) for (let c = 0; c < font.w; c++) for (let r = 0; r < ROWS; r++) if (glyphDot(font, text.charCodeAt(i), c, r) && !isLit(s, x0 + i * (font.w + 1) + c, r)) return false;
    return true;
  };
  const now = String(yearSaid(new Date())), old = String(yearSaid(new Date()) - 1);
  const seen: string[] = [];
  let first16 = 0;
  play(s, 48 * 60 / 126, { track: [['outro', 1e9]], each: function (_s, beat) {
    if (beat < 16) first16 = seen.length;
    const what = read(THANKS, FONT_STD) ? THANKS : read(now, FONT_CHONK) ? now : read(old, FONT_CHONK) ? old : '';
    if (what && seen[seen.length - 1] !== what) seen.push(what);
    if (beat > 1) assert.ok(lightOf(s) > 10, 'light at beat ' + beat.toFixed(2));
  } });
  assert.deepEqual(seen.slice(0, 3), [THANKS, old, now]);
  assert.ok(first16 >= 3, 'all three within sixteen beats: ' + first16);
});

test('Sign: something in the picture moves on every kick, in every chapter; and nothing on the sign, the field or the stage flashes faster than the beat (all eight palettes)', function () {
  const bad: string[] = [];
  PALETTES.forEach(function (pal, pi) {
    const palette: Colors = { a: new THREE.Color(pal.a), b: new THREE.Color(pal.b), c: new THREE.Color(pal.c) };
    for (const c of CHAPTERS) {
      if (pi > 0 && c !== 'peak' && c !== 'build' && c !== 'drop') continue;
      const s = new Sign();
      const len = c === 'drop' ? 16 : 128, series: number[][] = [[], [], []], beats: number[] = [];
      let moved = 0, quiet = 0, y0 = 0, lo = 0, hi = 0, l0 = 0, h0 = 0, bn = -1;
      play(s, len * 60 / 126, { track: [[c, len]], palette, finiteEvery: 7, each: function (sc, beat, st) {
        const g = guts(sc);
        series[0].push(lightOf(sc)); series[1].push((g.u.uSignL.value as THREE.Vector4).x + (g.u.uMisc.value as THREE.Vector4).z); series[2].push((g.u.uLaserCol.value as THREE.Color).r + (g.u.uLaserCol.value as THREE.Color).g);
        beats.push(beat);
        void st;
        // the totem's bounce and the dots' pulse in each beat
        const b = Math.floor(beat), y = g.totem.position.y, L = lightOf(sc);
        if (b !== bn) { if (bn > 0) { if (hi - lo > 0.004 || h0 - l0 > 1 || (g.u.uDance.value as THREE.Vector4).x > 0.004) moved++; else quiet++; } bn = b; lo = hi = y; l0 = h0 = L; }
        lo = Math.min(lo, y); hi = Math.max(hi, y); l0 = Math.min(l0, L); h0 = Math.max(h0, L);
        void y0;
      } });
      if (c !== 'breakdown' && quiet > 0) bad.push(pal.name + ' ' + c + ': nothing moved in ' + quiet + ' of ' + (moved + quiet) + ' beats');
      // a flash: up by more than half of the signal's own range within a tenth of a second; no two inside 0.8 of a beat
      series.forEach(function (x, k) {
        const max = Math.max.apply(null, x);
        if (max < 1e-3) return;
        let lastFlash = -1e9, n = 0;
        for (let i = 6; i < x.length; i++) {
          let low = Infinity;
          for (let j = i - 6; j < i; j++) low = Math.min(low, x[j]);
          if (x[i] - low > 0.5 * max) {
            if (beats[i] - lastFlash > 0.15 && beats[i] - lastFlash < 0.8) n++;
            lastFlash = beats[i];
          }
        }
        if (n > 2) bad.push(pal.name + ' ' + c + ': ' + ['the dots', 'the lights', 'the lasers'][k] + ' flash inside the beat ' + n + ' times');
      });
    }
  });
  assert.deepEqual(bad.slice(0, 10), []);
});

test('Sign: a jump of the deck lands in the right phrase of the chapter on that frame, on whole bars whatever fraction of a beat the chapter began on', function () {
  // the chapter began 0.4 beats after a bar line: its phrases still turn on the bar lines
  for (const start of [0, 12, 12.4, 11.6]) {
    for (const b of [start, start + 0.7, start + 15.2, start + 16.7, start + 200.3]) {
      const bi = Math.floor(b), at = placeIn(b - start, b, bi % 4, b - bi);
      const origin = 4 * Math.floor((start + 0.25) / 4);      // the bar line it began on, or after; or just before
      assert.ok(Math.abs(at.beat - (b - origin)) < 1e-9 && at.phrase === Math.max(0, Math.floor(at.beat / 16 + 1e-9)) && at.pb >= -0.25 && at.pb < 16, 'from ' + start + ' at ' + b + ': ' + JSON.stringify(at));
    }
  }
  // a dive starts on its phrase's one: cued to it or before it there is one, out again on time; cued into the middle of
  // that phrase there is none, and the sign is seen (no frame of the crowd, then the inside of the sign in the next)
  for (const [to, dives] of [[8, true], [15.9, true], [16.4, true], [20, false], [27, false], [35, false]] as Array<[number, boolean]>) {
    const s = new Sign();
    let from = -1, till = -1;
    play(s, (33 - Math.min(to, 32)) * 60 / 126 + 0.6, { track: [['peak', 1e9]], from: to, each: function (sc, beat) { const g = guts(sc); if (g.diving) { if (from < 0) from = beat; till = beat; } else assert.ok(g.world.visible, 'the field is seen'); } });
    assert.equal(from > 0, dives, 'cued to beat ' + to);
    if (dives) { assert.ok(from < Math.max(16, to) + 0.1, 'from its beat ' + from); assert.ok(till < 32.2, 'over at beat ' + till); }
  }
});

test('Sign: the dive lands where the music\'s phrase turns with the clock pulled or pushed, and the camera flies on without a step', function () {
  for (const pull of [0.1, 0.3, 0.6, -0.3]) {
    const s = new Sign();
    let landed = -1, was = false, step = 0;
    const prev = new THREE.Vector3();
    play(s, 24, { pull, each: function (sc, beat) {
      const g = guts(sc);
      if (was && !g.diving && landed < 0) landed = beat;
      if (g.world.visible && !g.tunnelShown && (landed >= 0 || (g.diving && g.diveB > 13))) step = Math.max(step, prev.distanceTo(sc.camera.position));
      was = g.diving;
      prev.copy(sc.camera.position);
    } });
    assert.ok(landed > 31.99 && landed < 32.6, 'landed at beat ' + landed.toFixed(2) + ' (pull ' + pull + ')');
    assert.ok(step < 0.12, 'the camera steps ' + step.toFixed(3) + ' m in a frame (pull ' + pull + ')');
  }
});

test('Sign: the invaders march one way through their bar wherever a drop put the phrase\'s one (origin 1, 2, 3, 5)', function () {
  for (const origin of [49, 50, 51, 53]) {
    const s = new Sign();
    let bars = 0;
    let xs: number[] = [];
    play(s, 66, {
      track: [['groove', 33], ['breakdown', origin - 33], ['drop', 16], ['peak', 1e9]],
      each: function (_s, _b, st) {
        const k = Math.floor(st.beatsIn / 16), pb = st.beatsIn % 16, step = Math.floor(pb) - 12;
        const fig = st.chapter === 'peak' ? figureFor('peak', k) : FIG.NONE;
        if ((fig !== FIG.INVADERS && fig !== FIG.CRABS) || step < 0) { xs = []; return; }
        if (pb % 1 < 0.3 || pb % 1 > 0.45) return;        // mid-beat, before the shot
        let left = -1;
        for (let c = 0; c < COLS && left < 0; c++) for (let r = 0; r < ROWS; r++) if (isLit(s, c, r)) { left = c; break; }
        if (xs[step] !== undefined) return;
        xs[step] = left;
        if (step === 3) {
          bars++;
          const up = xs.every(function (x, i) { return i === 0 || x >= xs[i - 1]; }), down = xs.every(function (x, i) { return i === 0 || x <= xs[i - 1]; });
          assert.ok((up || down) && xs[0] !== xs[3], 'origin ' + origin + ' phrase ' + k + ': ' + xs.join(','));
        }
      },
    });
    assert.ok(bars >= 2, 'figure bars after the drop at ' + origin + ': ' + bars);
  }
});

test('Sign: with the clock pulled or pushed, the sign changes colour only where the music\'s phrase turns (or inside a dive)', function () {
  for (const pull of [0.3, 0.6, -0.3]) {
    const s = new Sign();
    let hue = -1, ph = -1, was = false;
    const bad: string[] = [];
    play(s, 70, {
      v0: 1, pull, track: [['groove', 1e9]],
      each: function (sc, beat, _st, f) {
        const g = guts(sc), k = Math.floor(f.audio.beatIndex / 16);
        if (hue >= 0 && g.hue !== hue && !g.diving && !was && k === ph) bad.push('beat ' + beat.toFixed(3));
        assert.ok(g.diving || g.hue === signHue(f.variant), 'the phrase\'s colour');
        hue = g.hue; ph = k; was = g.diving;
      },
    });
    assert.deepEqual(bad.slice(0, 3), [], 'pull ' + pull);
  }
});

test('Sign: a lamp, a bubble, a flake or a puff that shows nothing (behind us, on the lens, not thrown) covers nothing: its quad goes out of the frame, not across it', function () {
  // thousands of them stand round the camera: one step missing here once drew black quads over the whole frame, at
  // seven times the frame's cost, and nothing to see of it
  const s = new Sign(), seen: Record<string, boolean> = {};
  s.scene.traverse(function (o) {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial, g = (o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry;
    if (!(m instanceof THREE.ShaderMaterial) || !g || !g.isInstancedBufferGeometry) return;
    const quad = g.getAttribute('position');
    if (!quad || (quad.count !== 4 && !g.getAttribute('aAlong'))) return;       // (a person, a totem: not in before its file is)
    const vs = m.vertexShader;
    const kind = /aAlong;/.test(vs) ? 'strings' : /aBulb;/.test(vs) ? 'bulbs' : /bandLight\(gBase/.test(vs) ? 'lamps' : /uMany/.test(vs) ? 'bubbles' : /uConf;/.test(vs) && /rise/.test(vs) ? 'smoke' : m.defines && 'CANNON' in m.defines ? 'cannons' : 'confetti';
    const out = /vec4\(2\.0, 2\.0, 2\.0, 1\.0\)/.test(vs);
    const when = { strings: /if \(z < 3\.0\) return;/, bulbs: /if \(z < 4\.0 \|\| F\.y < 1\.8\) return;/, lamps: /if \(z < 0\.5\) return;/, bubbles: /gl_Position = vFade < 0\.003 \? vec4\(2\.0/, smoke: /if \(vAl > 0\.003\) gl_Position/, cannons: /if \(vFade <= 0\.002\) return;/, confetti: /if \(vFade <= 0\.002\) return;/ }[kind];
    seen[kind] = out && when.test(vs);
  });
  assert.deepEqual(seen, { strings: true, bulbs: true, lamps: true, bubbles: true, confetti: true, cannons: true, smoke: true });
});

/** One frame at 126 BPM: the music's beat, the beat in the bar's place, the page's time, and a story. */
function storyFrame(beatPos: number, rel: number, time: number, t: number, dt: number, story: Story): Frame {
  const bi = Math.floor(rel + 1e-6), ph = Math.max(0, rel - bi), bd = story.chapter === 'breakdown' || story.chapter === 'build';
  const a = audio({
    time, dt, bpm: 126, beatPos, beatPhase: ph, beatIndex: bi, beatInBar: ((bi % 4) + 4) % 4, barPhase: ((((bi % 4) + 4) % 4) + ph) / 4,
    beat: Math.exp(-ph * 5), kick: bd ? 0 : Math.exp(-ph * 4), bass: 0.6, mid: 0.5, high: 0.4, intensity: bd ? 0.3 : 0.85, breakdown: bd,
  });
  return Object.assign({ audio: a, t, beats: t * 2.1, travel: t * 2, dt, colors, variant: Math.floor(rel / 16), story }, AT_REST) as Frame;
}

test('Sign: a DJ loops the last beats of a chapter (four, two, one or half a beat, many times, the beat clock looping with it or going on): the camera, the totem, the beams and the waves of light go on without a step, and the push of a build is not taken back', function () {
  const bad: string[] = [];
  for (const chapter of ['build', 'groove', 'peak', 'breakdown', 'outro', 'intro'] as Chapter[]) for (const loop of [4, 2, 1, 0.5]) for (const clockLoops of [true, false]) {
    const s = new Sign(), what = chapter + ', a loop of ' + loop + (clockLoops ? ', the clock too' : '');
    s.enter();
    const LEN = 32, DB = 2.1 / 60, at = LEN - 0.02;
    let inn = LEN - 9, music = 100 + inn, last: Chapter | null = null, loops = 0, looped = 0;
    const cam = new THREE.Vector3(), q = new THREE.Quaternion(), beam = new THREE.Vector3();
    let glow = -1, near = 1e9, turned = -1, worst = '';
    for (let k = 0; k < 900 && !worst; k++) {
      const st = told(chapter, inn, last, LEN, chapter === 'build' ? LEN - inn : null, chapter === 'peak' ? 1 : 0);
      last = chapter;
      const f = storyFrame(music, music - 100, 5 + k / 60, k / 60, 1 / 60, st);
      updateShared(f);
      s.update(f);
      const g = guts(s), nf = nonFinite(s), D = (g.u.uBeamD as unknown as { value: THREE.Vector3[] }).value[0], w = (g.u.uGlow.value as THREE.Vector4).w;
      if (nf) worst = 'not finite: ' + nf;
      if (looped > 0 && k > 0) {
        // (the sign has nothing of the music's old place in it: only what the eye would see jump)
        const d = s.camera.position.distanceTo((s as unknown as { restBar: THREE.Vector3 }).restBar), dw = ((w - glow) % 64 + 64) % 64;
        if (g.world.visible && !g.diving && cam.distanceTo(s.camera.position) > 0.09) worst = 'the camera steps ' + cam.distanceTo(s.camera.position).toFixed(3) + ' m';
        if (q.angleTo(g.totem.quaternion) > 0.045) worst = 'the totem turns ' + q.angleTo(g.totem.quaternion).toFixed(3);
        // (where the camera's phrase turns the beams' program does too: a light cue on the one)
        if (turned === (s as unknown as { camPhrase: number }).camPhrase && beam.angleTo(D) > 0.08) worst = 'a beam jumps ' + beam.angleTo(D).toFixed(3);
        if (dw > 1.06) worst = 'the waves of light jump ' + dw.toFixed(2) + ' beats';
        if (chapter === 'build' && d > near + 0.16) worst = 'the push is taken back: ' + d.toFixed(2) + ' m, it was at ' + near.toFixed(2);
        const u = [(g.u.uDance.value as THREE.Vector4).y, (g.u.uGlow.value as THREE.Vector4).x];
        if (u.some(function (x) { return x < 0 || x > 1; }) || (g.u.uSignL.value as THREE.Vector4).x < 0 || (g.u.uMisc.value as THREE.Vector4).z < 0) worst = 'a level out of its range';
        near = Math.min(near, d);
      }
      if (worst) { bad.push(what + ': ' + worst + ' in loop ' + loops); break; }
      cam.copy(s.camera.position); q.copy(g.totem.quaternion); beam.copy(D); glow = w; turned = (s as unknown as { camPhrase: number }).camPhrase;
      inn += DB; music += DB;
      looped = Math.max(looped, 1);
      if (inn >= at) { inn -= loop; loops++; if (clockLoops) music -= loop; }
    }
    if (!worst) assert.ok(loops >= 4, what + ': ' + loops + ' loops');
  }
  assert.deepEqual(bad.slice(0, 12), [], bad.length + ' of 48');
});

test('Sign: seen again after a while with no enter(), it is the show that was never seen before, frame for frame, in every chapter (also out of a dive, an outro\'s walk, a grown sign)', function () {
  const dive = ['uSignCol', 'uSignCol2', 'uSignHot', 'uPortal', 'uExit', 'uTP', 'uTR', 'uTC', 'uOpen'];   // read inside a dive only
  const bad: string[] = [];
  for (const before of [['peak', 20], ['outro', 40], ['build', 30]] as Array<[Chapter, number]>) for (const c of CHAPTERS) {
    const fresh = new Sign(), back = new Sign();
    let last: Chapter | null = null;
    back.enter();
    for (let k = 0; k < 200; k++) {
      const b = before[1] + k * 0.035, f = storyFrame(200 + b, b, 10 + k / 60, 30 + k / 60, 1 / 60, told(before[0], b, last, 64));
      last = before[0];
      updateShared(f); back.update(f);
    }
    fresh.enter();
    let l2: Chapter | null = null;
    for (let k = 0; k < 150; k++) {
      const b = 5.3 + k * 0.035, f = storyFrame(700 + b, b, 200 + k / 60, k / 60, k ? 1 / 60 : 0, told(c, b, l2, 64));
      l2 = c;
      updateShared(f); fresh.update(f); const h1 = snapHash(fresh, dive);
      back.update(f);
      if (snapHash(back, dive) !== h1) { bad.push(before[0] + ', then ' + c + ': frame ' + k); break; }
    }
  }
  assert.deepEqual(bad, []);
});

test('Sign: nothing seen switches in one frame where a chapter ends in the middle of a beat, from any chapter (a drop two beats old, a build in its countdown or its held breath, a figure\'s bar) to any but a drop: the light, the haze, the lasers, the beams and where they point, the ring, the bands\' patterns', function () {
  const bad: string[] = [];
  const levels = function (s: Sign): Array<[string, number, number]> {   // what, how much of it, how much of it there can be
    const u = guts(s).u as unknown as Record<string, { value: THREE.Vector4 & THREE.Color & number & THREE.Color[] & THREE.Vector3[] }>;
    const L = function (c: THREE.Color): number { return c.r * 0.21 + c.g * 0.72 + c.b * 0.07; };
    const out: Array<[string, number, number]> = [
      ['the fur\'s light', u.uLedGain.value, 8], ['the dots\' gain', u.uDotGain.value, 1.2], ['the bloom', s.bloom, 1], ['the haze round the sign', u.uMisc.value.y, 1],
      ['the stage', u.uMisc.value.z, 1], ['the sign\'s light', u.uSignL.value.x, 3], ['the lasers', L(u.uLaserCol.value), 0.7], ['the stage\'s logo', u.uStage.value.x, 1.3],
      ['the ring', u.uShock.value.y, 0.6], ['the stage\'s light', L(u.uStageCol.value), 0.4], ['the haze', L(u.uHazeCol.value), 0.14], ['the phones', u.uGlow.value.x, 0.85],
      ['the bands', u.uGlow.value.y, 1.5], ['the hands', u.uDance.value.y, 1], ['the split', s.split, 1], ['the stars', u.uStars.value, 1.3], ['the confetti', u.uConf.value.x, 1],
    ];
    for (let p = 0; p < 4; p++) { const t = u.uTurn.value; out.push(['pattern ' + p, (u.uShock.value.z === p ? 1 - t : 0) + (u.uShock.value.w === p ? t : 0), 1]); }
    for (let i = 0; i < 10; i++) { out.push(['beam ' + i, L(u.uBeamC.value[i]), 0.6]); out.push(['beam ' + i + ' across', u.uBeamD.value[i].x, 0.6]); out.push(['beam ' + i + ' towards us', u.uBeamD.value[i].z, 0.6]); }
    return out;
  };
  const starts: Array<[Chapter, number, number | null]> = [['intro', 9.5, null], ['groove', 13.5, null], ['groove', 24.5, null], ['breakdown', 20.5, null], ['build', 10.5, 9.5], ['build', 10.5, 1.45], ['drop', 0.5, null], ['drop', 13.5, null], ['peak', 13.5, null], ['peak', 45.5, null], ['outro', 6.5, null]];
  let runs = 0;
  for (const [from, at, toDrop] of starts) for (const to of CHAPTERS) {
    if (to === 'drop' || to === from) continue;
    runs++;
    const s = new Sign(), N = 60;      // it stays in its chapter for a second, and half a beat into a beat the next one begins
    s.enter();
    let last: Chapter | null = null, was: Array<[string, number, number]> | null = null;
    for (let k = -N; k < 40; k++) {
      const b = k * 0.035, st = k < 0 ? told(from, at + 2.1 + b, last, 64, toDrop === null ? null : toDrop - 2.1 - b > 0 ? toDrop - 1 - b : null, from === 'drop' || from === 'peak' ? 1 : 0) : told(to, b, last, 64, null, from === 'drop' || from === 'peak' ? 1 : 0);
      last = st.chapter;
      const f = storyFrame(300.5 + b, 300.5 + b, 20 + k / 60, 5 + (k + N) / 60, 1 / 60, st);
      f.audio.kick = 0; f.audio.intensity = 0.8;      // (the engine's own levels glide: only the show's are looked at)
      updateShared(f); s.update(f);
      const now = levels(s), onBeat = Math.floor(300.5 + b) !== Math.floor(300.5 + b - 0.035);
      if (was && k >= 0 && !onBeat) now.forEach(function (x, i) { if (Math.abs(x[1] - was![i][1]) > 0.14 * x[2]) bad.push(from + ' ' + at + ' to ' + to + ': ' + x[0] + ' ' + was![i][1].toFixed(2) + ' -> ' + x[1].toFixed(2) + ' in frame ' + k); });
      was = now;
    }
  }
  assert.ok(runs > 50);
  assert.deepEqual(bad.slice(0, 14), [], bad.length + ' steps in ' + runs + ' changes');
});

// WHEN a thing happens is the music's clock alone (the frame the beat's phase wraps in, the bar's place in a.beatIndex).
// The scene's own counts (from its entry, from a chapter's beginning) say how far a thing has come, never when it steps.
test('Sign: every way of the sign that steps, in a chapter begun at any quarter of a bar and at three phases of a beat, steps on the kick (the typed ones on its half too), never in between, and nothing stands still at its first value', function () {
  const bad: string[] = [], seen: Record<string, number> = {};
  const DB = 2.1 / 60;
  for (const q of [0, 1, 2, 3]) for (const ph0 of [0, 0.37, 0.9]) for (const [c, len, beats] of [['intro', 16, 16], ['groove', null, 118], ['outro', null, 20], ['build', 32, 32]] as Array<[Chapter, number | null, number]>) {
    const s = new Sign(), start = q + ph0, what = c + ' begun at beat ' + start.toFixed(2) + ' of a bar';
    s.enter();
    let last: Chapter | null = null, was: Float32Array | null = null, n = -1;
    const said = function (text: string): void { if (bad.filter(function (x) { return x.startsWith(what); }).length < 2) bad.push(what + ': ' + text); };
    const still: Array<[number, string, number, number]> = [];   // the first beats: the time, the dots, the light, how white
    for (let k = 0; k * DB < beats; k++) {
      const inn = k * DB, rel = start + inn, r0 = rel - DB;
      const st = told(c, inn, last, len, c === 'build' ? Math.max(0, Math.ceil(start + 32) - rel) : null);
      last = c;
      const f = storyFrame(100 + rel, rel, 5 + k / 60, k / 60, 1 / 60, st);
      f.audio.kick = 0;
      updateShared(f); s.update(f);
      const d = s.pixels.data, wrapped = Math.floor(rel + 1e-6) !== Math.floor(r0 + 1e-6), half = Math.floor(rel * 2 + 2e-6) !== Math.floor(r0 * 2 + 2e-6);
      const at = placeIn(inn, 100 + rel, f.audio.beatInBar, f.audio.beatPhase), way = wayFor(c, at.phrase, at.pb), fig = figureFor(c, at.phrase) !== FIG.NONE && at.pb >= 12;
      let up = 0, lit = 0, white = 0;
      for (let i = 0; i < d.length; i += 4) {
        const v = Math.max(d[i], d[i + 1], d[i + 2]);
        if (was) up = Math.max(up, v - Math.max(was[i], was[i + 1], was[i + 2]));
        if (v > 0.3) { lit++; white += Math.min(d[i], d[i + 1], d[i + 2]) / v; }
      }
      if (inn < 2.2) still.push([inn, Array.from(d).map(function (x) { return x.toFixed(3); }).join(), lit, lit ? white / lit : 0]);
      if (k > 1 && !guts(s).diving && !fig) {
        if (way === WAY.BOOT && up > 0.08 && !wrapped) said('dots come on off the kick, at phase ' + f.audio.beatPhase.toFixed(2));
        if ((way === WAY.ONE_BY_ONE || way === WAY.TYPE || (way === WAY.THANKS && at.beat < 16)) && up > 0.25 && !half) said(way + ' steps off the kick, at phase ' + f.audio.beatPhase.toFixed(2));
        if (way === WAY.BOOT && wrapped && inn < 11 && up < 0.2) said('no new dots on the kick at ' + inn.toFixed(2));
        seen[way] = (seen[way] || 0) + 1;
      }
      if (c === 'build') { const m = numberOn(s); if (m > 0 && n > 0 && m !== n && !wrapped) said('the number changes off the kick, at phase ' + f.audio.beatPhase.toFixed(2)); if (m > 0) n = m; }
      was = d.slice();
    }
    // it does not stand still at its first value for longer than a beat, and a landing's white falls
    for (let i = 0; i < still.length; i++) {
      const j = still.findIndex(function (x) { return x[0] >= still[i][0] + 1.03; });
      if (j < 0) break;
      let same = true;
      for (let k = i + 1; k <= j && same; k++) same = still[k][1] === still[i][1];
      if (same) { said('the sign stands still from beat ' + still[i][0].toFixed(2)); break; }
    }
    if (c === 'groove') { const x = still.filter(function (y) { return y[0] > 0.7 && y[0] < 1.2; }); if (x.some(function (y) { return y[3] > 0.6; })) said('the landing stays white: ' + Math.max.apply(null, x.map(function (y) { return y[3]; })).toFixed(2)); }
    if (c === 'outro') { const a0 = still[0][2], a1 = still.filter(function (y) { return y[0] > 1.05; })[0][2]; if (!(a1 > a0)) said('the first letters wait: ' + a0 + ' dots, a beat later ' + a1); }
  }
  assert.deepEqual(bad.slice(0, 16), [], bad.length + ' faults');
  for (const w of [WAY.BOOT, WAY.ONE_BY_ONE, WAY.TYPE, WAY.THANKS]) assert.ok(seen[w] > 500, 'way ' + w + ' was seen: ' + seen[w]);
});

// Every shortcut (the snap into a drop, the early way out of a dive) from every state it can be taken in.
/** Plays `before` (chapter, beats of it, its length) and then `to`; `each` on every frame of `to`, with the beats in it,
 *  and on the last one before it (below 0). */
function shortcut(before: Array<[Chapter, number, number | null]>, to: Chapter, beats: number, each: (s: Sign, inn: number) => void, cue = 0): void {
  const s = new Sign(), DB = 2.1 / 60;
  s.enter();
  let last: Chapter | null = null, b = 200, k = 0, drops = 0;
  const step = function (c: Chapter, inn: number, len: number | null): void {
    const f = storyFrame(b, b - 200, 5 + k / 60, k / 60, 1 / 60, told(c, inn, last, len, null, c === 'peak' ? 1 : drops));
    last = c; k++; b += DB;
    updateShared(f); s.update(f);
  };
  for (const [c, n, len] of before) { if (c === 'peak') drops = 1; for (let i = 0; i * DB < n; i++) step(c, i * DB, len); }
  each(s, -DB);      // the last frame before the change
  if (to === 'drop') drops++;
  for (let i = 0; i * DB < beats; i++) { step(to, cue + i * DB, to === 'drop' ? 16 : null); each(s, i * DB); }
}
/** How much of the frame shows the field: all of it but the dot's disc, none inside the sign, the orb's share as it opens. */
function fieldSeen(s: Sign): number {
  const g = guts(s), W = 1920, H = 1080, P = g.u.uPortal.value as THREE.Vector4, C = g.u.uTC.value as THREE.Vector4;
  if (!g.world.visible) return 0;
  if (!g.tunnelShown || C.w <= 0) return 1;
  if (P.w > 0.5 && P.z < 1e5) return 1 - Math.min(1, Math.PI * P.z * P.z / (W * H));
  const E = g.u.uExit.value as THREE.Vector4, d = Math.abs((g.u.uTP.value as THREE.Vector3).z - E.x);
  const inside = d < E.y ? 1 : Math.min(1, Math.PI * Math.pow(E.y / Math.sqrt(Math.max(d * d - E.y * E.y, 1e-3)) / C.x * H / 2, 2) / (W * H));
  return Math.max(inside * E.z, 1 - C.w);
}
/** Watches the camera, frame by frame, wherever some of the field is seen: `found` says the first jump, a frame's step far
 *  over the steps before and after it. No state is let off: a cut is made where nothing of the field is seen. */
class CameraWatch {
  private was = -1;
  private pos = new THREE.Vector3();
  private quat = new THREE.Quaternion();
  private steps: Array<[number, number, number]> = [];     // the beat, metres, degrees (-1: unseen)
  frame(s: Sign, inn: number): void {
    const now = fieldSeen(s), both = this.was > 0.1 && now > 0.1;
    if (this.was >= 0) this.steps.push([inn, both ? this.pos.distanceTo(s.camera.position) : -1, both ? this.quat.angleTo(s.camera.quaternion) * 180 / Math.PI : -1]);
    this.was = now; this.pos.copy(s.camera.position); this.quat.copy(s.camera.quaternion);
  }
  found(): string {
    const t = this.steps;
    for (let i = 0; i < t.length; i++) {
      const by = function (j: number): number { return 1.5 * Math.max(i ? t[i - 1][j] : 0, i + 1 < t.length ? t[i + 1][j] : 0, 0); };
      if (t[i][1] > by(1) + 0.06) return 'the camera jumps ' + t[i][1].toFixed(2) + ' m at beat ' + t[i][0].toFixed(2);
      if (t[i][2] > by(2) + 1) return 'the camera turns ' + t[i][2].toFixed(1) + ' degrees at beat ' + t[i][0].toFixed(2);
    }
    return '';
  }
}

test('Sign: a drop at every half beat of the intro, of a build, of a two-beat build after a short intro, of a dive, a breakdown, an outro: the word stands across the frame from the drop\'s first frame', function () {
  const rows: Array<Array<[Chapter, number, number | null]>> = [];
  for (let n = 0.5; n < 16; n += 0.5) { rows.push([['intro', n, 16]]); rows.push([['peak', 16 + n, null]]); rows.push([['breakdown', 8, null], ['build', n, null]]); }
  for (let n = 0.5; n < 32; n += 1.5) rows.push([['intro', n, 32]]);
  for (let n = 1; n < 12; n++) rows.push([['intro', n, 16], ['build', 2, null]]);
  for (let n = 1; n < 12; n += 2) for (const c of ['outro', 'intro', 'breakdown'] as Chapter[]) rows.push([['peak', 20, null], [c, n, c === 'intro' ? 16 : null]]);   // the grown sign on its way back to the hand
  for (let n = 2; n < 20; n += 3) { rows.push([['breakdown', n, null]]); rows.push([['outro', n, null]]); rows.push([['groove', n, null]]); }
  const bad: string[] = [];
  for (const r of rows) {
    const what = r.map(function (x) { return x[0] + ' ' + x[1]; }).join(', ');
    let worst = '';
    shortcut(r, 'drop', 1.4, function (s, inn) {
      if (worst || inn < 0) return;
      const g = guts(s), M = g.totem.matrixWorld;
      const a = dotPosition(0, 3, new THREE.Vector3()).applyMatrix4(M).project(s.camera), z = dotPosition(58, 3, new THREE.Vector3()).applyMatrix4(M).project(s.camera);
      if (!g.world.visible || g.tunnelShown) worst = 'the inside of the sign is still drawn';
      else if (!(z.x - a.x > 1.6 && z.x - a.x < 2.1 && Math.abs(a.x + z.x) < 0.3 && Math.abs(a.y + z.y) < 0.7)) worst = 'the word from ' + a.x.toFixed(2) + ',' + a.y.toFixed(2) + ' to ' + z.x.toFixed(2) + ',' + z.y.toFixed(2);
      if (worst) worst += ' at beat ' + inn.toFixed(2);
    });
    if (worst) bad.push('a drop after ' + what + ': ' + worst);
  }
  assert.deepEqual(bad.slice(0, 12), [], bad.length + ' of ' + rows.length);
});

for (const from of ['peak', 'build'] as Chapter[]) test('Sign: a change of chapter at every ' + (from === 'peak' ? 'half beat of a dive, every quarter of its first beat and of its way out' : 'half beat of a push through the crowd') + ': the field is never cut away in a frame, the camera never jumps or turns in one while it is seen, and a dive is out again within eight beats', function () {
  const bad: string[] = [];
  for (const to of ['breakdown', 'outro', 'groove', 'build', 'intro'] as Chapter[]) for (let n = 0.25; n < 16; n += from === 'peak' && (n < 1 || n >= 12) ? 0.25 : 0.5) {
    if (from === to) continue;
    const what = from + (from === 'peak' ? ', its dive at ' : ' at beat ') + n + ', then ' + to;
    let was = -1, worst = '', dived = false;
    const watch = new CameraWatch();
    shortcut(from === 'peak' ? [['peak', 16 + n, null]] : [['breakdown', 8, null], ['build', n, 16]], to, 9, function (s, inn) {
      const g = guts(s), now = fieldSeen(s);
      watch.frame(s, inn);
      if (was >= 0) {
        if (!worst && Math.abs(now - was) > 0.5) worst = 'the field goes from ' + was.toFixed(2) + ' of the frame to ' + now.toFixed(2) + ' at beat ' + inn.toFixed(2);
        if (!worst && inn > 8 && g.diving) worst = 'still in the dive at beat ' + inn.toFixed(2);
      }
      was = now; dived = dived || g.diving;
    });
    worst = worst || watch.found();
    if (worst) bad.push(what + ': ' + worst);
    if (from === 'peak' && n > 1.5 && n < 15 && !dived) bad.push(what + ': there was no dive');
  }
  assert.deepEqual(bad.slice(0, 14), [], bad.length + ' faults');
});

test('Sign: a deck cued to any place in the first beat of a dive\'s phrase: the dive starts from where the camera is', function () {
  const bad: string[] = [];
  for (let c = 0; c < 0.95; c += 0.09) {
    let dived = false;
    const watch = new CameraWatch();
    shortcut([['groove', 4 + c, null]], 'peak', 6, function (s, inn) { watch.frame(s, inn); dived = dived || guts(s).diving; }, 16 + c);
    if (watch.found()) bad.push('cued to ' + (16 + c).toFixed(2) + ': ' + watch.found());
    if (!dived) bad.push('cued to ' + (16 + c).toFixed(2) + ': no dive');
  }
  assert.deepEqual(bad, []);
});

test('Sign: at a phrase\'s line, however the sums of beats are rounded, the phrase and its beat agree: never the new phrase with a beat below 0', function () {
  for (let k = 1; k < 12; k++) for (const e of [-2e-8, -1.5e-8, -1e-9, -1e-12, 0, 1e-12, 1e-9]) {
    const at = e < 0 ? placeIn(16 * k + e, 400 + 16 * k + e, 3, 1 + e) : placeIn(16 * k + e, 400 + 16 * k + e, 0, e);
    assert.ok(at.phrase === k ? at.pb >= 0 && at.pb < 1e-6 : at.phrase === k - 1 && at.pb > 15.9, k + ' phrases and ' + e + ': ' + JSON.stringify(at));
  }
});

test('Sign: a deck with a longer or a shorter intro takes over from the microphone in the middle of one: no dot of the word that was lit goes out, and new ones go on coming on the kick', function () {
  const bad: string[] = [], DB = 2.1 / 60;
  for (const at of [4.3, 7, 10.4, 13.6]) for (const left of [2, 12, 62, 250]) {
    const s = new Sign(), what = 'at beat ' + at + ', ' + left + ' beats left';
    s.enter();
    let last: Chapter | null = null, was: Float32Array | null = null, more = 0, off = 0;
    for (let k = 0; k * DB < at + Math.min(left, 12) - 0.2; k++) {
      const b = k * DB, st = told('intro', b, last, 16);
      if (b >= at) { st.p = at / 16 + (1 - at / 16) * Math.min(1, (b - at) / left); st.beatsLeft = left - (b - at); st.source = 'decks'; } else st.source = 'microphone';
      last = 'intro';
      const f = storyFrame(100 + b, b, 5 + k / 60, k / 60, 1 / 60, st);
      f.audio.kick = 0;
      updateShared(f); s.update(f);
      const d = s.pixels.data, wrapped = Math.floor(b + 1e-6) !== Math.floor(b - DB + 1e-6);
      let gone = 0;
      if (was) for (let i = 0; i < d.length; i += 4) {
        const v = Math.max(d[i], d[i + 1], d[i + 2]), w = Math.max(was[i], was[i + 1], was[i + 2]);
        if (w > 0.2 && v < 0.02) gone++;
        if (b > at && v > w + 0.25) { more++; if (!wrapped) off++; }
      }
      if (gone) { bad.push(what + ': ' + gone + ' dots go out in one frame at beat ' + b.toFixed(2)); break; }
      if (off) { bad.push(what + ': ' + off + ' dots come on off the kick at beat ' + b.toFixed(2)); break; }
      was = d.slice();
    }
    if (!more && at < 12) bad.push(what + ': no more dots come on');      // (after 13 of 16 beats all of them are on)
  }
  assert.deepEqual(bad.slice(0, 12), [], bad.length + ' faults');
});

test('Sign: a DJ loops four beats of the intro six times: the dots hold where they are, and go on when the music does', function () {
  const s = new Sign(), DB = 2.1 / 60;
  s.enter();
  let last: Chapter | null = null;
  const lit: number[] = [];      // the furthest dot that is on, in the order they come on, at each kick
  for (let k = 0; k * DB < 34; k++) {
    const b = k * DB, inn = b < 8 ? b : b < 28 ? 4 + ((b - 8) % 4) : b - 20;
    const f = storyFrame(100 + b, b, 5 + k / 60, k / 60, 1 / 60, told('intro', inn, last, 16));
    last = 'intro'; f.audio.kick = 0;
    updateShared(f); s.update(f);
    if (Math.floor(b + 1e-6) !== Math.floor(b - DB + 1e-6)) lit.push((s as unknown as { lit: number }).lit);
  }
  assert.ok(Math.abs(lit[7] - 0.5) < 0.01, 'after 8 of 16 beats: ' + lit[7].toFixed(3));
  assert.ok(lit[27] - lit[7] < 1.01 / 16, 'after the loop no more than the beat that was due: ' + lit[27].toFixed(3));
  assert.ok(lit[33] > lit[27] + 0.25, 'six beats later: ' + lit[33].toFixed(3));
});

/** The share of the people d metres from where the phone lights begin who hold one up now (the shaders' gHold and upBy, the mean of all who stand there). */
function lightsAt(s: Sign, d: number): number {
  const u = guts(s).u, up = Math.min(1, (u.uGlow.value as THREE.Vector4).x * 0.86), edge = (u.uSpread.value as THREE.Vector4).z;
  let sum = 0;
  for (let r = 0.1; r < 1; r += 0.2) { const x = Math.min(1, Math.max(0, (d * (0.7 + 0.6 * r) / edge - 0.8) / 0.2)); sum += 1 - x * x * (3 - 2 * x); }
  return up * sum / 5;
}
/** How far the camera stands from where the phone lights begin (m of the field). */
function cameraFromLights(s: Sign): number {
  const u = guts(s).u, F = u.uFld.value as THREE.Vector4, at = u.uSpread.value as THREE.Vector4, c = s.camera.position;
  return Math.hypot((c.x - F.x) * F.w - at.x, (c.z - F.z) * F.w - at.y);
}
/** Watches people who stand still, all over the field from the sign's foot to the horizon: the largest share of those at any place who raised a phone and put it down again. */
class LightWatch {
  private at: Array<[number, number]> = [];
  private low: number[] = [];
  private top: number[] = [];
  worst = 0;
  where = '';
  constructor() { for (const d of [0, 2, 4, 7, 11, 16, 23, 32, 45, 64, 90, 130, 180, 250]) for (let a = 0; a < (d ? 8 : 1); a++) this.at.push([d * Math.sin(a * Math.PI / 4), d * Math.cos(a * Math.PI / 4)]); }
  frame(s: Sign, b: number): void {
    const o = guts(s).u.uSpread.value as THREE.Vector4;
    this.at.forEach((p, i) => {
      const x = lightsAt(s, Math.hypot(p[0] - o.x, p[1] - o.y));
      if (this.low[i] === undefined || x < this.low[i]) this.low[i] = this.top[i] = x;      // still going out from the chapter before: none has come up yet
      this.top[i] = Math.max(this.top[i], x);
      const again = Math.min(this.top[i] - x, this.top[i] - this.low[i]);
      if (again > this.worst) { this.worst = again; this.where = (100 * again).toFixed(1) + '% of the people ' + Math.hypot(p[0], p[1]).toFixed(0) + ' m from the sign, by beat ' + b.toFixed(1); }
    });
  }
}
/** Where a breakdown stands: how far out the phone lights are (m), how high the camera is over the field's ground (m of the totem). */
function wayOf(s: Sign): [number, number] {
  const u = guts(s).u, F = u.uFld.value as THREE.Vector4;
  return [(u.uSpread.value as THREE.Vector4).z, s.camera.position.y - F.y];
}
/** A breakdown of `len` beats (null: the microphone's, its length unknown) after a groove or a peak; `at` gives the story's beat for a beat played. */
function float(grown: boolean, len: number | null, beats: number, at: (b: number) => number, each: (s: Sign, b: number) => void, then: Chapter | null = null): void {
  const s = new Sign(), DB = 2.1 / 60, before = 8;
  s.enter();
  let last: Chapter | null = null, k = 0;
  for (let b = -before; b < beats + (then ? 6 : 0); b += DB, k++) {
    const c: Chapter = b < 0 ? (grown ? 'peak' : 'groove') : b < beats ? 'breakdown' : then!;
    const st = c === 'breakdown' ? told(c, at(b), last, len, null, grown ? 1 : 0) : told(c, b < 0 ? 32 + b + before : b - beats, last, 32, c === 'build' ? 32 - b + beats : null, grown ? 1 : 0);
    last = c;
    const f = storyFrame(400 + b, 400 + b, 5 + k / 60, k / 60, 1 / 60, st);
    updateShared(f); s.update(f); each(s, b);
  }
}

test('Sign: a long breakdown is on its way from its beginning to its end: the phone lights go from a few round us out over the whole field, and the camera goes up over them (but for the time the sign is let down, and it with the sign); a DJ\'s loop holds or goes on, it never takes them back', function () {
  for (const grown of [false, true]) for (const len of [64, 160, 240]) for (const loop of [false, true]) {
    const what = (grown ? 'grown' : 'in the hand') + ', ' + len + ' beats' + (loop ? ', the four beats at the middle eight times' : '');
    const mid = len / 2, seen: Array<[number, number, number]> = [], beats = loop ? len + 28 : len;
    let at = 0;
    const lights = new LightWatch();      // from the breakdown's first frame
    float(grown, len, beats, function (b) { return !loop || b < mid ? b : b < mid + 32 ? mid + ((b - mid) % 4) : b - 28; }, function (s, b) {
      if (b < 0) return;
      const [out, y] = wayOf(s);
      lights.frame(s, b);
      for (const share of [0.1, 0.5, 0.97]) if (b >= beats * share && at < beats * share) seen.push([out, y, (s as unknown as { poseLow: number }).poseLow]);
      at = b;
    });
    assert.equal(seen.length, 3, what);
    assert.ok(seen[1][0] > seen[0][0] * 1.8 && seen[2][0] > seen[1][0] * 1.8, what + ': the lights reach ' + seen.map(function (x) { return x[0].toFixed(0); }).join(', ') + ' m');
    assert.ok(seen[2][1] > seen[0][1] && (seen[1][2] > 0.01 || (seen[1][1] > seen[0][1] && seen[2][1] > seen[1][1])), what + ': the camera is ' + seen.map(function (x) { return x[1].toFixed(2); }).join(', ') + ' up');
    assert.ok(lights.worst < 0.02, what + ': lights come up and go out again: ' + lights.where);
  }
});

test('Sign: a breakdown opens dark, from any chapter and wherever that left the camera, in the hand and under the grown sign: from its first frame on no light comes up that goes out again, none far out in its first six beats; the first ones come up round the camera, and within ten beats one in five there has theirs up', function () {
  const bad: string[] = [], DB = 2.1 / 60;
  // the chapter before, how long it is, how much of it is played (a build broken off early, half way, at its end), how long the breakdown is
  const from: Array<[Chapter, number, number, number | null]> = [];
  for (const len of [8, 160, null]) from.push(['intro', 16, 16, len], ['groove', 32, 32, len], ['build', 32, 3, len], ['build', 32, 16, len], ['build', 32, 32, len], ['drop', 16, 4, len], ['drop', 16, 16, len], ['outro', 32, 32, len], ['outro', 32, 6, len]);
  for (let n = 16; n <= 128; n += 16) from.push(['peak', n, n, 160], ['groove', n, n, 160]);
  for (const [before, long, played, len] of from) for (const drops of [0, 1, 2, 3]) {
    if (drops === 0 && (before === 'drop' || before === 'peak')) continue;
    const s = new Sign(), what = before + ' (' + played + ' of ' + long + '), ' + drops + ' drops, then a breakdown of ' + (len || 'the microphone\'s') + ' beats', lights = new LightWatch();
    // (after an intro or an outro the sign grows under a breakdown with a drop behind it, and the field shrinks round us: its people do not stand still)
    const still = drops === 0 || (before !== 'intro' && before !== 'outro');
    s.enter();
    let last: Chapter | null = null, k = 0, far = 0, least = 1, farWas = 0, seen = false;
    for (let b = -Math.min(played, 17); b < Math.min(len || 10, 10); b += DB, k++) {
      const st = b < 0 ? told(before, b + played, last, long, before === 'build' ? long - b - played : null, drops) : told('breakdown', b, last, len, null, drops);
      last = st.chapter;
      const f = storyFrame(400 + b, 400 + b, 5 + k / 60, k / 60, 1 / 60, st);
      updateShared(f); s.update(f);
      const out = lightsAt(s, 90) + lightsAt(s, 180), up = lightsAt(s, 0), off = cameraFromLights(s), reach = wayOf(s)[0];
      if (b >= 0) {
        if (still) lights.frame(s, b);
        if (b < 6) far = Math.max(far, out - farWas);
        if (!seen && up > least + 0.05) { seen = true; if (off > 0.95 * reach) bad.push(what + ': the first lights come up ' + off.toFixed(0) + ' m from the camera, and reach ' + reach.toFixed(0) + ' m, at beat ' + b.toFixed(1)); }
      }
      least = b < 0 ? up : Math.min(least, up);
      farWas = b < 0 ? out : Math.min(farWas, out);
    }
    if (lights.worst > 0.02) bad.push(what + ': up and out again: ' + lights.where);
    if (far > 0.002) bad.push(what + ': ' + (50 * far).toFixed(1) + '% of the people far out raise a phone');
    const round = lightsAt(s, cameraFromLights(s));
    if (len !== 8 && round < 0.2) bad.push(what + ': only ' + (100 * round).toFixed(0) + '% of those round the camera have theirs up after ten beats');
  }
  assert.deepEqual(bad.slice(0, 40), [], bad.length + ' faults');
});

test('Sign: a deck cued to the beginning of a long breakdown: for its first two phrases the camera stands well among the first phone lights, in the hand and under the sign grown once, twice, three times', function () {
  for (const drops of [0, 1, 2, 3]) {
    const s = new Sign();
    let worst = 0, at = 0, last: Chapter | null = null;
    s.enter();
    for (let k = 0; k * 0.035 < 32; k++) {
      const b = k * 0.035, f = storyFrame(400 + b, 400 + b, 5 + k / 60, k / 60, 1 / 60, told('breakdown', b, last, 160, null, drops));
      last = 'breakdown';
      updateShared(f); s.update(f);
      const off = cameraFromLights(s) / wayOf(s)[0];
      if (off > worst) { worst = off; at = b; }
    }
    assert.ok(worst < 0.65, drops + ' drops: at beat ' + at.toFixed(1) + ' the camera is ' + worst.toFixed(2) + ' of their reach from where they begin');
  }
});

test('Sign: from a breakdown of 8, 16 or 160 beats, or one of the microphone\'s, into the build, or cut short into any chapter: the lights leave from where they are, and (into any but a drop) the camera too', function () {
  const bad: string[] = [];
  for (const grown of [false, true]) for (const [len, beats] of [[8, 8], [16, 16], [160, 160], [160, 50], [null, 40]] as Array<[number | null, number]>) for (const to of ['build', 'groove', 'outro', 'intro', 'peak', 'drop'] as Chapter[]) {
    if (to !== 'build' && beats === 160) continue;
    const watch = new CameraWatch(), what = (grown ? 'grown, ' : 'in the hand, ') + len + ' beats, after ' + beats + ' ' + to;
    let was = 0, worst = 1;
    float(grown, len, beats, function (b) { return b; }, function (s, b) {
      if (b > beats - 2) watch.frame(s, b - beats);
      const out = wayOf(s)[0];
      if (was && b > 0) worst = Math.max(worst, out / was, was / out);
      was = out;
    }, to);
    if (to !== 'drop' && watch.found()) bad.push(what + ': ' + watch.found());
    if (worst > 1.25) bad.push(what + ': the lights\' edge goes ' + worst.toFixed(2) + ' times as far in one frame');
  }
  assert.deepEqual(bad, []);
});

test('Sign: chapters of two beats, one after the other, and a two-beat build after an outro: finite, the levels between those of the chapters, the camera above the ground', function () {
  const s = new Sign();
  s.enter();
  const row: Chapter[] = ['outro', 'build', 'drop', 'peak', 'breakdown', 'build', 'drop', 'outro', 'build', 'breakdown', 'groove', 'intro', 'peak', 'build', 'drop'];
  let last: Chapter | null = null, k = 0, drops = 0;
  for (let n = 0; n < 60; n++) {
    const c = row[n % row.length];
    if (c === 'drop') drops++;
    for (let b = 0; b < 2; b += 0.035, k++) {
      const st = told(c, b, last, 2, c === 'build' ? 2 - b : null, drops);
      last = c;
      const f = storyFrame(50 + n * 2 + b, n * 2 + b, 9 + k / 60, k / 60, 1 / 60, st);
      updateShared(f); s.update(f);
      const g = guts(s), fld = g.u.uFld.value as THREE.Vector4, L = g.u.uGlow.value as THREE.Vector4;
      assert.equal(nonFinite(s), null, c + ' at ' + b.toFixed(2));
      assert.ok((s.camera.position.y - fld.y) * fld.w > 1.4, c + ': the camera above the ground');
      assert.ok(fld.w >= 1 && fld.w <= GROWN[3] + 1e-9 && L.x >= 0 && L.x <= 0.86 && L.y >= 0 && L.y <= 1.5, c + ': ' + [fld.w, L.x, L.y].join(', '));
    }
  }
});

test('Sign: the dots stand as on the real sign: 60 a metre along a strip, the rows 20 mm apart (10 mm strips, 10 mm between)', function () {
  assert.equal(ROW_PITCH, 0.02);
  const a = dotPosition(0, 0, new THREE.Vector3()), b = dotPosition(1, 0, new THREE.Vector3()), c = dotPosition(0, 1, new THREE.Vector3());
  assert.ok(Math.abs(b.x - a.x - 1 / 60) < 1e-12, 'columns 1/60 m apart');
  assert.ok(Math.abs(a.y - c.y - 0.02) < 1e-12, 'rows 20 mm apart, row 0 at the top');
  // the seven rows centred on the bar: the middle row (the dive's dot's row) at its centre line
  assert.equal(dotPosition(DOT_COL, DOT_ROW, new THREE.Vector3()).y, 0);
  assert.ok(Math.abs(dotPosition(0, 0, new THREE.Vector3()).y + dotPosition(0, 6, new THREE.Vector3()).y) < 1e-12);
  // the face of dots and the bar round it, taller than they were (0.117 m of dots, now 0.14 m)
  const s = new Sign() as unknown as { totem: THREE.Group };
  const box = new THREE.Box3();
  s.totem.children.forEach(function (o) {
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry;
    if (g && g.type === 'PlaneGeometry') { g.computeBoundingBox(); box.copy(g.boundingBox!); }
  });
  assert.ok(Math.abs(box.max.y - box.min.y - 7 * 0.02) < 1e-9, 'the face is seven rows tall: ' + (box.max.y - box.min.y));
  // the logo in dots keeps its shape: about 1200 / 300 * (240 / 300) wide per height of its letters, with the rows taller
  const L = logoDots();
  assert.equal(L.w, Math.ceil(1200 / (240 / ROWS / 1.2)));
  assert.ok(L.w <= COLS, 'the logo fits the bar');
});

test('Sign: a side is 60 columns by 7 rows (the sign is double sided), APHEX centred on it, the dive going into the H\'s crossbar at the bar\'s middle', function () {
  assert.equal(COLS, 60);
  assert.equal(ROWS, 7);
  // a side is a metre long: 60 dots at 60 a metre
  assert.ok(Math.abs(dotPosition(COLS - 1, 0, new THREE.Vector3()).x - dotPosition(0, 0, new THREE.Vector3()).x - 59 / 60) < 1e-12);
  assert.ok(Math.abs(dotPosition(0, 0, new THREE.Vector3()).x + dotPosition(COLS - 1, 0, new THREE.Vector3()).x) < 1e-12, 'centred on the pole');
  // the slam: the fat word centred on the panel (8 dark columns either side, as near as 60 - 44 allows)
  const s = new Sign();
  const px = s.pixels;
  px.clear();
  const wC = textWidth('APHEX', FONT_CHONK);
  assert.equal(wC, 44);
  const home = Math.floor((COLS - wC) / 2);
  px.text('APHEX', FONT_CHONK, home, 99, function (_ci, col, row) { px.dot(col, row, 1, 1, 1); });
  let first = COLS, last = -1;
  for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (px.data[(r * COLS + c) * 4] > 0) { first = Math.min(first, c); last = Math.max(last, c); }
  assert.equal(first, 8);
  assert.equal(COLS - 1 - last, 9, 'the last glyph column is blank: the word itself is centred to a column');
  // the dot a dive goes into is lit in the slammed word: the H's crossbar (its middle row), one column from the bar's centre
  assert.equal(DOT_ROW, 3);
  assert.ok(px.data[(DOT_ROW * COLS + DOT_COL) * 4] > 0, 'the dive\'s dot is one of the word\'s');
  const hCols = [home + 18, home + 24];   // the H: art columns 18..24
  assert.ok(DOT_COL > hCols[0] && DOT_COL < hCols[1], 'inside the H, on its crossbar');
  assert.ok(Math.abs(dotPosition(DOT_COL, DOT_ROW, new THREE.Vector3()).x) <= 1 / 60, 'at the bar\'s middle');
});

test('Sign: double sided: the back face shows the same text, reading left to right and the right way up from behind (not mirrored)', function () {
  const s = new Sign() as unknown as { totem: THREE.Group };
  const faces = s.totem.children.filter(function (o) { return ((o as THREE.Mesh).geometry as THREE.BufferGeometry).type === 'PlaneGeometry'; }) as THREE.Mesh[];
  assert.equal(faces.length, 2, 'two faces of dots');
  s.totem.updateMatrixWorld(true);
  // the dots at (u, v) of each face, in the bar's frame: u 0 is column 0, v 1 is row 0
  const at = function (m: THREE.Mesh, u: number, v: number): THREE.Vector3 {
    const g = m.geometry as THREE.BufferGeometry;
    const pos = g.getAttribute('position'), uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) if (uv.getX(i) === u && uv.getY(i) === v) return new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(m.matrix);
    throw new Error('no corner ' + u + ',' + v);
  };
  const normal = function (m: THREE.Mesh): THREE.Vector3 { return new THREE.Vector3(0, 0, 1).applyQuaternion(m.quaternion); };
  const front = faces.filter(function (m) { return normal(m).z > 0; })[0], back = faces.filter(function (m) { return normal(m).z < 0; })[0];
  assert.ok(front && back, 'one faces the front, one the back');
  assert.ok(at(back, 0, 1).z < at(front, 0, 1).z, 'the back face behind the front one');
  // a viewer in front, and one behind, each looking at the bar: column 0 on their left, row 0 on top
  const views: Array<{ name: string; m: THREE.Mesh; eye: THREE.Vector3 }> = [
    { name: 'from the front', m: front, eye: new THREE.Vector3(0.1, -0.3, 1.5) },
    { name: 'from behind', m: back, eye: new THREE.Vector3(-0.1, -0.3, -1.6) },
    { name: 'from behind, to one side', m: back, eye: new THREE.Vector3(0.8, 0.2, -1.2) },
  ];
  for (const v of views) {
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.01, 100);
    cam.position.copy(v.eye);
    cam.lookAt(0, 0, -0.025);
    cam.updateMatrixWorld(true);
    const c0 = at(v.m, 0, 1).project(cam), c1 = at(v.m, 1, 1).project(cam), r6 = at(v.m, 0, 0).project(cam);
    const facing = normal(v.m).dot(new THREE.Vector3().subVectors(v.eye, at(v.m, 0, 1))) > 0;
    assert.ok(facing, v.name + ': the face looks at the viewer');
    assert.ok(c1.x > c0.x, v.name + ': the text runs left to right');
    assert.ok(c0.y > r6.y, v.name + ': row 0 on top');
    assert.ok((c1.x - c0.x) * (c0.y - r6.y) - (c1.y - c0.y) * (c0.x - r6.x) > 0, v.name + ': not mirrored');
  }
});

test('Sign: every measure of the bar in the file follows the grid (a side 60 x 7): the light, the haze, the dust, the fur, the tunnel, the invaders', function () {
  const G = GEOM;
  const s = new Sign();
  const sc = s as unknown as { furMat: THREE.ShaderMaterial; fuzzMat: THREE.ShaderMaterial; domeMat: THREE.ShaderMaterial; dustMat: THREE.ShaderMaterial; tunMat: THREE.ShaderMaterial; totem: THREE.Group };
  const num = function (src: string, re: RegExp, what: string): number[] {
    const m = re.exec(src);
    assert.ok(m, what + ': not found in the shader');
    return m!.slice(1).map(Number);
  };
  // the light along the bar: the texel barLight() reads for bar x (its formula as the shader has it)
  const lu = /float u = clamp\(\(x \+ ([-\d.]+)\) \* ([\d.]+) \+ ([\d.]+) - ([\d.]+), 0\.0, ([\d.]+)\)/.exec(sc.furMat.vertexShader);
  assert.ok(lu, 'barLight: not found in the shader');
  const [ax, bx, cx, dx, umax] = lu!.slice(1).map(Number);
  const texel = function (x: number): number { return (x + ax) * bx + cx - dx; };
  // the haze round the sign: bar x at the two ends of the bar (sx 0 and 1)
  const hm = /barLight\(\(?sx \* 2\.0 - 1\.0\)?(?: \* ([\d.]+))?, 1\.0\)/.exec(sc.domeMat.fragmentShader);
  assert.ok(hm, 'the haze: not found in the shader');
  const hk = hm![1] === undefined ? 1 : Number(hm![1]);
  // the windows the dust and the fur measure the dots' distance from
  const dust = num(sc.dustMat.vertexShader, /vec2 q = vec2\(clamp\(lp\.x, (-[\d.]+), ([\d.]+)\), clamp\(lp\.y, (-[\d.]+), ([\d.]+)\)\)/, 'the dust');
  const fur = num(sc.furMat.vertexShader, /vec2 q = vec2\(clamp\(P\.x, (-[\d.]+), ([\d.]+)\), clamp\(P\.y, (-[\d.]+), ([\d.]+)\)\)/, 'the fur');
  const [gate] = num(sc.tunMat.fragmentShader, /float c0 = floor\(h\.x \+ ([\d.]+)\)/, 'the tunnel');
  // fur: no lock (or stray fibre) grows out of a face of dots (a root inside a window, in front of the front face or
  // behind the back); the pole's locks hang from under the bar (rooted below it, growing down) or are its tuft above
  let through = 0, roots = 0, poleUp = 0, poleBetween = 0, poleLocks = 0;
  for (const mat of [sc.furMat, sc.fuzzMat]) {
    const g = (s.scene.getObjectByProperty('material', mat) as THREE.Mesh).geometry as THREE.InstancedBufferGeometry;
    const root = g.getAttribute('aRoot'), dir = g.getAttribute('aDir'), q = g.getAttribute('aQ');
    for (let i = 0; i < root.count; i++) {
      const x = root.getX(i), y = root.getY(i), z = root.getZ(i);
      roots++;
      if (Math.abs(x) < G.WIN_X && Math.abs(y) < G.WIN_Y && (z > 0 || z < G.BAR_BACK)) through++;
      if (q.getY(i) < 0.5) continue;
      poleLocks++;
      if (y > -G.BAR_Y && y < G.BAR_Y) poleBetween++;
      if (y < -G.BAR_Y && dir.getY(i) >= 0) poleUp++;
    }
  }
  // the invaders' rank on the panel, over every step of its bar in two phrases running, so marching both ways (the
  // phrase's own count sets the way: phrase 0 marches left, phrase 1 right; the leftmost and rightmost lit column)
  let left = COLS, right = -1, frames = 0;
  {
    play(s, 23, {
      track: [['groove', 1e9]],
      each: function (sc2, beat) {
        const pb = beat % 16;
        if (figureFor('groove', Math.floor(beat / 16)) === FIG.LEVELS) return;
        if (!(sc2 as unknown as { figureOn: boolean }).figureOn || pb < 12.3 || pb % 1 < 0.3 || pb % 1 > 0.45) return;
        frames++;
        for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) {
          const o = (r * COLS + c) * 4;
          if (sc2.pixels.data[o] + sc2.pixels.data[o + 1] + sc2.pixels.data[o + 2] > 0.01) { left = Math.min(left, c); right = Math.max(right, c); }
        }
      },
    });
  }
  const close = function (a: number, b: number): boolean { return Math.abs(a - b) < 1e-3; };
  const rows: Array<[string, boolean, string]> = [
    ['the dots span the window, x', close(dotPosition(0, 0, new THREE.Vector3()).x - G.PITCH / 2, -G.WIN_X) && close(dotPosition(COLS - 1, 0, new THREE.Vector3()).x + G.PITCH / 2, G.WIN_X), String(G.WIN_X)],
    ['the dots span the window, y', close(dotPosition(0, 0, new THREE.Vector3()).y + G.ROW_PITCH / 2, G.WIN_Y) && close(dotPosition(0, ROWS - 1, new THREE.Vector3()).y - G.ROW_PITCH / 2, -G.WIN_Y), String(G.WIN_Y)],
    ['the light texture holds a side', G.LIGHT_W === COLS + 2 * G.LIGHT_PAD, String(G.LIGHT_W)],
    ['barLight: column 0\'s own light', close(texel(dotPosition(0, 0, new THREE.Vector3()).x), G.LIGHT_PAD), String(texel(dotPosition(0, 0, new THREE.Vector3()).x))],
    ['barLight: the middle column\'s own light', close(texel(dotPosition(DOT_COL, 0, new THREE.Vector3()).x), G.LIGHT_PAD + DOT_COL), String(texel(dotPosition(DOT_COL, 0, new THREE.Vector3()).x))],
    ['barLight: the last column\'s own light', close(texel(dotPosition(COLS - 1, 0, new THREE.Vector3()).x), G.LIGHT_PAD + COLS - 1), String(texel(dotPosition(COLS - 1, 0, new THREE.Vector3()).x))],
    ['barLight: the bar\'s ends inside the texture', texel(-G.BAR_X) >= 0 && texel(G.BAR_X) <= umax, texel(-G.BAR_X) + '..' + texel(G.BAR_X) + ' of ' + umax],
    ['the haze: the bar\'s ends at the window\'s', close(hk, G.WIN_X), String(hk)],
    ['the dust\'s window', close(dust[0], -G.WIN_X) && close(dust[1], G.WIN_X) && close(dust[2], -G.WIN_Y) && close(dust[3], G.WIN_Y), dust.join(',')],
    ['the fur\'s window', close(fur[0], -G.WIN_X) && close(fur[1], G.WIN_X) && close(fur[2], -G.WIN_Y) && close(fur[3], G.WIN_Y), fur.join(',')],
    ['the tunnel\'s gates centred on the columns', close(gate, (COLS - 1) / 2), String(gate)],
    ['no fur grows out of a face', through === 0 && roots > 20000, through + ' of ' + roots + ' roots'],
    ['the pole\'s fur hangs from under the bar (none between the faces)', poleBetween === 0 && poleLocks > 3000, poleBetween + ' of ' + poleLocks],
    ['the pole\'s fur under the bar grows down', poleUp === 0, poleUp + ' growing up'],
    ['the invaders seen', frames > 20, frames + ' frames'],
    ['the invaders\' rank clear of the panel\'s left edge', left >= 1, String(left)],
    ['the invaders\' rank clear of the panel\'s right edge', right <= COLS - 2, String(right)],
  ];
  const bad = rows.filter(function (r) { return !r[1]; }).map(function (r) { return r[0] + ' (' + r[2] + ')'; });
  assert.deepEqual(bad, [], rows.length + ' measures');
});

// ---------------------------------------------------------------------------------------------------------
// Its own exit (into a dot) and entrance (out of one): artifacts/aphex-landing/briefs-20261128/transitions-interface.md.
// While no own move plays it is exactly the usual show; a move is a pure function of exit / arrive, so a change
// called off leaves the show exactly where it was; a whole move is finite and bounded at any tempo, with dt 0 and a
// stall; the dot it goes into stays on screen and its lens fills the frame before its light does.

interface MoveF { exit?: number; arrive?: number; moment?: Moment; own?: boolean; moveBeats?: number }
interface Step { dt: number; bd?: boolean; mv: MoveF | null }

/** Plays a Sign from entry at `bpm` (phrases every 16 beats from v0), frame k as `at` says; `each` after each frame. */
function drive(s: Sign, bpm: number, n: number, at: (k: number) => Step, each: (k: number, beat: number) => void, v0 = 2): void {
  s.enter();
  let beat = 0.37, t = 0, variant = v0, lastInt = Math.floor(beat), calmAt = -1, last: Chapter | null = null;
  for (let k = 0; k < n; k++) {
    const w = at(k);
    t += w.dt;
    beat += w.dt * bpm / 60;
    const bi = Math.floor(beat), ph = beat - bi;
    const onBeat = bi > lastInt;
    if (onBeat) lastInt = bi;
    const onPhrase = onBeat && bi % 16 === 0;
    if (onPhrase) variant++;
    const bd = !!w.bd;
    const a = audio({
      time: t, dt: w.dt, bpm, beatPos: beat, beatPhase: ph, beatIndex: bi, beatInBar: bi % 4, barPhase: ((bi % 4) + ph) / 4,
      beat: Math.exp(-ph * 5), kick: bd ? 0 : Math.exp(-ph * 4), bass: bd ? 0.2 : 0.8, mid: 0.5, high: 0.4,
      intensity: bd ? 0.2 : 0.85, breakdown: bd, onBeat, onBar: onBeat && bi % 4 === 0, onPhrase,
    });
    calmAt = !bd ? -1 : calmAt < 0 ? (k === 0 ? 0 : beat) : calmAt;
    const story = told(bd ? 'breakdown' : 'peak', bd ? beat - calmAt : beat, last);
    last = story.chapter;
    const f = Object.assign({ audio: a, t, beats: beat, travel: beat, dt: w.dt, colors, variant, story }, AT_REST) as Frame;
    if (w.mv) Object.assign(f, { exit: 0, arrive: 1, moment: 'break', own: true, moveBeats: 8 }, w.mv);
    updateShared(f);
    s.update(f);
    each(k, beat);
  }
}

type Inner = { world: THREE.Group; totem: THREE.Group; tunnelShown: boolean; lightData: Float32Array; diving: boolean; diveB: number; u: { uField: { value: THREE.Vector4 }; uKeep: { value: number } } };
function inner(s: Sign): Inner { return s as unknown as Inner; }

/** Everything the scene drives, to the bit (its own uniforms, not the contract's two; the camera; what is drawn;
 *  the dots and their light), as one hash. */
function snapHash(s: Sign, but: string[] = []): string {
  const nums: number[] = [];
  const take = (x: unknown): void => {
    if (typeof x === 'number') nums.push(x);
    else if (typeof x === 'boolean') nums.push(x ? 1 : 0);
    else if (x instanceof THREE.Vector3) nums.push(x.x, x.y, x.z);
    else if (x instanceof THREE.Vector4) nums.push(x.x, x.y, x.z, x.w);
    else if (x instanceof THREE.Vector2) nums.push(x.x, x.y);
    else if (x instanceof THREE.Color) nums.push(x.r, x.g, x.b);
    else if (x instanceof THREE.Matrix4 || x instanceof THREE.Matrix3) nums.push(...x.elements);
    else if (Array.isArray(x)) x.forEach(take);
  };
  const seen = new Set<unknown>();
  s.scene.traverse(function (o) {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial;
    if (!(m instanceof THREE.ShaderMaterial)) return;
    for (const k of Object.keys(m.uniforms).sort()) {
      if (k === 'uShowExit' || k === 'uShowArrive' || but.indexOf(k) >= 0 || seen.has(m.uniforms[k])) continue;
      seen.add(m.uniforms[k]);
      take(m.uniforms[k].value);
    }
    take(o.visible);
  });
  const c = s.camera;
  take([c.position, c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w, c.fov, c.near, inner(s).world.visible, inner(s).tunnelShown]);
  const all = new Float64Array(nums.length + s.pixels.data.length + inner(s).lightData.length);
  all.set(nums);
  all.set(s.pixels.data, nums.length);
  all.set(inner(s).lightData, nums.length + s.pixels.data.length);
  const w = new Uint32Array(all.buffer);
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < w.length; i++) { h1 = Math.imul(h1 ^ w[i], 0x01000193) >>> 0; h2 = Math.imul(h2 + w[i], 0x5bd1e995) >>> 0; h2 ^= h2 >>> 13; }
  return all.length + ':' + h1.toString(16) + ':' + h2.toString(16);
}

function hashes(bpm: number, n: number, at: (k: number) => Step, v0 = 2): string[] {
  const s = new Sign();
  const out: string[] = [];
  drive(s, bpm, n, at, function () { out.push(snapHash(s)); }, v0);
  return out;
}

test('Sign declares its own moves: into a dot when it leaves, out of one when it comes in', function () {
  assert.deepEqual(new Sign().moves, {
    exit: { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 3, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 4, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 3, under: 'fade' } },
  });
  // how far into the dot: only an own move, the exit or the entrance backwards, eased, 0 and 1 exactly at the ends
  assert.equal(intoDot(AT_REST), 0);
  assert.equal(intoDot({ own: false, exit: 0.7, arrive: 1 }), 0);
  assert.equal(intoDot({ own: false, exit: 0, arrive: 0.2 }), 0);
  assert.equal(intoDot({ own: true, exit: 0, arrive: 1 }), 0);
  assert.equal(intoDot({ own: true, exit: 1, arrive: 1 }), 1);
  assert.equal(intoDot({ own: true, exit: 0, arrive: 0 }), 1);
  assert.ok(Math.abs(intoDot({ own: true, exit: 0.3, arrive: 1 }) - intoDot({ own: true, exit: 0, arrive: 0.7 })) < 1e-12);
  assert.equal(intoDot({ own: true, exit: NaN, arrive: NaN }), 0);
});

test('Sign: while no own move plays, nothing differs from the show simply playing, whatever exit and arrive say (a dive and a breakdown included)', function () {
  const cases: Array<{ name: string; mv: (x: number) => MoveF }> = [
    { name: 'a hand-over of the set, leaving', mv: function (x) { return { moment: 'phrase', own: false, exit: x, moveBeats: 4 }; } },
    { name: 'a hand-over of the set, arriving', mv: function (x) { return { moment: 'return', own: false, arrive: x, moveBeats: 4 }; } },
    { name: 'a drop, not own', mv: function (x) { return { moment: 'drop', own: false, arrive: x, moveBeats: 1 }; } },
    { name: 'own, at exit 0', mv: function () { return { moment: 'break', own: true, exit: 0 }; } },
    { name: 'own, at arrive 1', mv: function () { return { moment: 'return', own: true, arrive: 1, moveBeats: 3 }; } },
    { name: 'own drop entrance, at arrive 1', mv: function () { return { moment: 'drop', own: true, arrive: 1, moveBeats: 1 }; } },
  ];
  const n = 1500;   // 52 beats at 126: the dive from beat 16 to 32, the breakdown from frame 1100
  const step = function (k: number, mv: MoveF | null): Step { return { dt: k % 97 === 50 ? 0 : 1 / 60, bd: k > 1100, mv }; };
  const A = hashes(126, n, function (k) { return step(k, null); });
  cases.forEach(function (c) {
    const B = hashes(126, n, function (k) { return step(k, c.mv((k % 60) / 59)); });
    for (let k = 0; k < n; k++) assert.equal(B[k], A[k], c.name + ': frame ' + k);
  });
});

test('Sign: a change called off (exit 0 to 0.6 and back, arrive 0 to 0.4 and back, across the start of a dive) ends exactly where it never moved', function () {
  const cases: Array<{ name: string; mv: (x: number) => MoveF }> = [
    { name: 'into the dot at a breakdown, called off', mv: function (x) { return { moment: 'break', exit: 0.6 * x, moveBeats: 8 }; } },
    { name: 'into the dot at a phrase, run back', mv: function (x) { return { moment: 'phrase', exit: 0.6 * x, moveBeats: 3 }; } },
    { name: 'out of the dot at a return, called off', mv: function (x) { return { moment: 'return', arrive: 0.4 * x, moveBeats: 3 }; } },
    { name: 'out of the dot at a breakdown, called off', mv: function (x) { return { moment: 'break', arrive: 0.4 * x, moveBeats: 8 }; } },
    { name: 'out of the dot on a drop, run back', mv: function (x) { return { moment: 'drop', arrive: 0.4 * x, moveBeats: 1 }; } },
  ];
  // beats 12 to 22 at 126 BPM: the move goes out over frames 332..532 and back over 532..652, and the dive the show
  // starts on its own at beat 16 (frame ~446) starts in the middle of it; both ways a ratio of whole numbers
  const xOf = function (k: number): number { return k < 332 || k >= 652 ? -1 : k < 532 ? (k - 332) / 200 : (652 - k) / 120; };
  const n = 1100;
  const A = hashes(126, n, function () { return { dt: 1 / 60, mv: null }; });
  cases.forEach(function (c) {
    let moved = false, dived = false;
    const s = new Sign();
    drive(s, 126, n, function (k) { const x = xOf(k); return { dt: 1 / 60, mv: x < 0 ? null : c.mv(x) }; }, function (k) {
      const h = snapHash(s);
      if (xOf(k) > 0 && h !== A[k]) moved = true;
      if (xOf(k) > 0 && inner(s).diving) dived = true;
      // before and after the move (an entrance at arrive 0 is not at rest: it is the start, in the dot)
      if (xOf(k) < 0) assert.equal(h, A[k], c.name + ': frame ' + k);
    });
    assert.ok(moved, c.name + ': the move showed');
    assert.ok(dived, c.name + ': the show\'s own dive began during the move');
  });
});

test('Sign: a whole exit and a whole entrance are finite and bounded at 120, 128, 140 and 174 BPM, with dt 0 and a stall', function () {
  const moves: Array<{ name: string; moment: Moment; side: 'exit' | 'arrive'; beats: number; bd: boolean }> = [
    { name: 'into the dot at a breakdown', moment: 'break', side: 'exit', beats: 8, bd: true },
    { name: 'into the dot at a return', moment: 'return', side: 'exit', beats: 3, bd: false },
    { name: 'into the dot at a phrase', moment: 'phrase', side: 'exit', beats: 3, bd: false },
    { name: 'out of the dot on a drop', moment: 'drop', side: 'arrive', beats: 1, bd: false },
    { name: 'out of the dot at a breakdown', moment: 'break', side: 'arrive', beats: 8, bd: true },
    { name: 'out of the dot at a return', moment: 'return', side: 'arrive', beats: 3, bd: false },
    { name: 'out of the dot at a phrase', moment: 'phrase', side: 'arrive', beats: 3, bd: false },
  ];
  for (const bpm of [120, 128, 140, 174]) {
    for (const mvd of moves) {
      const s = new Sign();
      const si = inner(s);
      const what = bpm + ' BPM, ' + mvd.name;
      let start = -1, prevField = -1, prevR = -1, worstField = 0, worstZoom = 1, firstField = -1, wasDiving = false;
      // dt 0 twice, a stall of 3 s in the middle of the move, else 60 frames a second
      const dtOf = function (k: number): number { return k === 120 || k === 121 ? 0 : k === 160 ? 3 : 1 / 60; };
      let beatNow = 0;
      drive(s, bpm, 700, function (k) {
        const dt = dtOf(k);
        if (k < 100) return { dt, bd: mvd.bd, mv: null };
        const b = beatNow + dt * bpm / 60;
        if (k === 100) start = b;
        // as the director runs it: linear in beats over the move, then held at its end
        const x = Math.min(1, (b - start) / mvd.beats);
        return { dt, bd: mvd.bd, mv: mvd.side === 'exit' ? { moment: mvd.moment, exit: x, moveBeats: mvd.beats } : { moment: mvd.moment, exit: 0, arrive: x, moveBeats: mvd.beats } };
      }, function (k, beat) {
        beatNow = beat;
        assert.equal(nonFinite(s), null, what + ': frame ' + k);
        const fld = si.u.uField.value.w;
        assert.ok(fld >= 0 && fld <= 1, what + ': the dot\'s light ' + fld);
        assert.ok(si.u.uKeep.value >= 0.3 - 1e-12 && si.u.uKeep.value <= 1, what + ': the fur drawn ' + si.u.uKeep.value);
        assert.ok(s.camera.fov > 30 && s.camera.fov < 110, what + ': the field of view ' + s.camera.fov);
        assert.ok(s.camera.near > 0 && s.camera.near <= 0.05, what + ': the near plane ' + s.camera.near);
        // the totem is drawn until the dot's light covers the frame, and the light is drawn while it shows (the
        // show's own dive, which may run under the move, draws the inside of the sign besides)
        if (fld >= 1) assert.equal(si.world.visible, false, what + ': the totem not drawn under the light');
        if (fld > 0) assert.equal(si.tunnelShown, true, what + ': the light drawn');
        if (!si.diving) {
          assert.equal(si.world.visible, fld < 1, what + ': the totem drawn');
          assert.equal(si.tunnelShown, fld > 0, what + ': nothing more drawn');
        }
        if (k === 100) firstField = fld;
        // the dot's lens on screen, in pixels at 1080
        s.camera.updateMatrixWorld(true);
        const d = dotPosition(DOT_COL, DOT_ROW, new THREE.Vector3()).applyMatrix4(inner(s).totem.matrixWorld);
        const dist = d.distanceTo(s.camera.position);
        const R = 0.26 / 60 / dist * 540 / Math.tan(s.camera.fov * Math.PI / 360);
        const dt = dtOf(k);
        if (k > 100 && k !== 160 && dt > 0 && prevField >= 0) {
          // nothing comes on or goes in one frame: the dot's light moves at most half its way in a frame, the dot
          // grows or shrinks at most 2.2 times in a frame (the drop's burst at 174)
          worstField = Math.max(worstField, Math.abs(fld - prevField));
          if (fld < 1 && prevField < 1 && !si.diving && !wasDiving) worstZoom = Math.max(worstZoom, R / prevR, prevR / R);
        }
        prevField = fld; prevR = R; wasDiving = si.diving;
      });
      const m = intoDot({ own: true, exit: mvd.side === 'exit' ? 1 : 0, arrive: 1 });
      if (mvd.side === 'exit') {
        assert.equal(m, 1);
        assert.equal(si.u.uField.value.w, 1, what + ': ends in the dot\'s light');
        assert.equal(si.world.visible, false, what + ': the totem not drawn under it');
      } else {
        assert.equal(firstField, 1, what + ': begins in the dot\'s light');
        assert.equal(si.u.uField.value.w, 0, what + ': ends with no light of its own');
        assert.equal(si.world.visible, true, what + ': ends on the totem');
      }
      assert.ok(worstField <= 0.5, what + ': the dot\'s light moves ' + worstField.toFixed(3) + ' of its way in a frame');
      assert.ok(worstZoom <= 2.2, what + ': the dot grows ' + worstZoom.toFixed(2) + ' times in a frame');
    }
  }
});

test('Sign: through its own move the dot stays on screen, the text reads the right way round, and the dot\'s lens fills the frame before its light does', function () {
  const W = 1920, H = 1080;
  const cases: Array<{ name: string; v0: number; bd: boolean; settle: number; move: number }> = [];
  cases.push({ name: 'after the drop', v0: 2, bd: false, settle: 300, move: 150 });
  for (const settle of [360, 900, 1500]) cases.push({ name: 'a breakdown, frame ' + settle, v0: 2, bd: true, settle, move: 150 });
  // in the show's own dive, flying out over the crowd (the camera outside the sign: its beats 13.6 to 15.7)
  cases.push({ name: 'the dive coming out', v0: 2, bd: false, settle: 836, move: 60 });
  for (const c of cases) {
    const s = new Sign();
    const totem = inner(s).totem;
    let worst = '';
    const MOVE = c.move;
    drive(s, 126, c.settle + MOVE + 1, function (k) {
      if (k <= c.settle) return { dt: 1 / 60, bd: c.bd, mv: null };
      return { dt: 1 / 60, bd: c.bd, mv: { moment: 'phrase', exit: (k - c.settle) / MOVE, moveBeats: 3 } };
    }, function (k) {
      if (k <= c.settle) return;
      if (c.name === 'the dive coming out') assert.ok(inner(s).diving && inner(s).diveB > 13.4, 'still coming out of the dive: ' + inner(s).diveB);
      const m = intoDot({ own: true, exit: (k - c.settle) / MOVE, arrive: 1 });
      const cam = s.camera;
      cam.updateMatrixWorld(true);
      totem.updateMatrixWorld(true);
      const M = totem.matrixWorld;
      const d = dotPosition(DOT_COL, DOT_ROW, new THREE.Vector3()).applyMatrix4(M);
      const p = d.clone().project(cam);
      assert.ok(p.z > -1 && p.z < 1, c.name + ': the dot in front at m ' + m.toFixed(3));
      assert.ok(Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.95, c.name + ': the dot on screen at m ' + m.toFixed(3) + ': ' + p.x.toFixed(3) + ',' + p.y.toFixed(3));
      // the text the right way round while the totem is drawn
      if (inner(s).world.visible) {
        const a = dotPosition(DOT_COL - 1, DOT_ROW, new THREE.Vector3()).applyMatrix4(M).project(cam);
        const b = dotPosition(DOT_COL + 1, DOT_ROW, new THREE.Vector3()).applyMatrix4(M).project(cam);
        const t = dotPosition(DOT_COL, DOT_ROW - 1, new THREE.Vector3()).applyMatrix4(M).project(cam);
        const u = dotPosition(DOT_COL, DOT_ROW + 1, new THREE.Vector3()).applyMatrix4(M).project(cam);
        const rx = b.x - a.x, ry = b.y - a.y, ux = t.x - u.x, uy = t.y - u.y;
        assert.ok(rx > 0, c.name + ': text runs left to right at m ' + m.toFixed(3));
        assert.ok(rx * uy - ry * ux > 0, c.name + ': not mirrored at m ' + m.toFixed(3));
      }
      // once the dot's light is half in, the dot's lens covers every corner of the frame
      if (inner(s).u.uField.value.w >= 0.5) {
        const e = new THREE.Vector3(1, 0, 0).applyQuaternion(totem.quaternion).multiplyScalar(0.26 / 60).add(d).project(cam);
        const cx = (p.x * 0.5 + 0.5) * W, cy = (p.y * 0.5 + 0.5) * H;
        const R = Math.hypot((e.x - p.x) * 0.5 * W, (e.y - p.y) * 0.5 * H);
        const far = Math.max(Math.hypot(cx, cy), Math.hypot(W - cx, cy), Math.hypot(cx, H - cy), Math.hypot(W - cx, H - cy));
        if (!(R > far)) worst = c.name + ': the lens ' + R.toFixed(0) + ' px, the far corner ' + far.toFixed(0) + ' px at m ' + m.toFixed(3);
      }
    }, c.v0);
    assert.equal(worst, '', worst);
    assert.equal(inner(s).u.uField.value.w, 1, c.name + ': ends in the dot\'s light');
  }
});

/** A frame of the music at `beat` (126 BPM, phrases every 16 beats from variant 2), with an own move's fields. */
function frameAt(beat: number, dt: number, mv: MoveF | null): Frame {
  const bi = Math.floor(beat), ph = beat - bi, prev = Math.floor(beat - dt * 126 / 60);
  const onBeat = bi > prev, onPhrase = onBeat && bi % 16 === 0;
  const a = audio({
    time: beat * 60 / 126, dt, bpm: 126, beatPos: beat, beatPhase: ph, beatIndex: bi, beatInBar: bi % 4, barPhase: ((bi % 4) + ph) / 4,
    beat: Math.exp(-ph * 5), kick: Math.exp(-ph * 4), bass: 0.8, mid: 0.5, high: 0.4, intensity: 0.85, onBeat, onBar: onBeat && bi % 4 === 0, onPhrase,
  });
  const f = Object.assign({ audio: a, t: beat * 60 / 126, beats: beat, travel: beat, dt, colors, variant: 2 + Math.floor(beat / 16), story: told('peak', beat, 'drop') }, AT_REST) as Frame;
  if (mv) Object.assign(f, { exit: 0, arrive: 1, moment: 'phrase', own: true, moveBeats: 3 }, mv);
  return f;
}

test('Sign: what it believes when it is seen again comes from the frame: its own entrance is the same for a new show, one brought back with no enter(), and one whose own exit was called off or cut before it went unseen', function () {
  const DT = 1 / 60, STEP = DT * 126 / 60, AT = 100.2;
  type Hist = (s: Sign) => void;
  const feed = function (s: Sign, from: number, to: number, mv: (beat: number) => MoveF | null): void {
    for (let b = from; b < to; b += STEP) { const f = frameAt(b, DT, mv(b)); updateShared(f); s.update(f); }
  };
  const hists: Array<{ name: string; h: Hist }> = [
    { name: 'a new show (enter())', h: function () { /* nothing before */ } },
    { name: 'brought back with no enter(), after a phrase and a dive of its own', h: function (s) { feed(s, 0.2, 40, function () { return null; }); } },
    { name: 'its own exit called off, then unseen', h: function (s) { feed(s, 0.2, 20, function (b) { return b < 10 || b > 18 ? null : { exit: b < 14 ? (b - 10) / 4 * 0.6 : (18 - b) / 4 * 0.6 }; }); } },
    { name: 'cut in the middle of its own exit, then unseen', h: function (s) { feed(s, 0.2, 13, function (b) { return b < 10 ? null : { exit: (b - 10) / 4 }; }); } },
    // unseen for a tenth of a second only: no gap or count can tell this entrance from the show simply going on
    { name: 'brought back after a tenth of a second unseen', h: function (s) { feed(s, 0.2, AT - 0.21, function () { return null; }); } },
  ];
  const look = function (s: Sign): string {
    const u = inner(s).u as unknown as { uField: { value: THREE.Vector4 }; uFieldHot: { value: THREE.Color } };
    const o = (DOT_ROW * COLS + DOT_COL) * 4;
    return [u.uField.value.toArray().join(','), u.uFieldHot.value.toArray().join(','), Array.from(s.pixels.data.slice(o, o + 3)).join(',')].join(' | ');
  };
  let ref: string[] | null = null;
  for (const hh of hists) {
    const s = new Sign();
    s.enter();
    hh.h(s);
    // its entrance at a phrase, three beats, from AT (the show was not updated in between: unseen)
    const seen: string[] = [];
    for (let b = AT; b < AT + 3.5; b += STEP) {
      const f = frameAt(b, DT, { exit: 0, arrive: Math.min(1, (b - AT) / 3) });
      updateShared(f);
      s.update(f);
      seen.push(look(s));
    }
    assert.ok(seen[0].indexOf(',1 |') > 0, hh.name + ': the entrance begins in the dot\'s light: ' + seen[0]);
    if (!ref) ref = seen;
    else seen.forEach(function (v, i) { assert.equal(v, ref![i], hh.name + ': frame ' + i + ' of the entrance'); });
  }
});

test('Sign: every layer it draws follows its own move: at 0 exactly the usual picture, half way the camera nearer the dot and no light yet, at 1 only the dot\'s light (in a crowd view, inside its own dive, coming out of it)', function () {
  const DT = 1 / 60, STEP = DT * 126 / 60;
  const states = [
    { name: 'a crowd view', until: 10.1 },
    { name: 'inside its own dive', until: 24.1 },      // the dive from beat 16: b 8, the world hidden by the inside
    { name: 'coming out of its own dive', until: 30.0 }, // b 14: the flight out over the crowd
  ];
  const rows: string[] = [];
  for (const st of states) {
    const run = function (x: number | null): { s: Sign; hash: string; dist: number } {
      const s = new Sign();
      s.enter();
      let last: Frame | null = null;
      for (let b = 0.2; b < st.until; b += STEP) { last = frameAt(b, DT, null); updateShared(last); s.update(last); }
      const f = frameAt(st.until, DT, x === null ? null : { exit: x, moment: 'break', moveBeats: 8 });
      updateShared(f);
      s.update(f);
      const d = dotPosition(DOT_COL, DOT_ROW, new THREE.Vector3()).applyMatrix4(inner(s).totem.matrixWorld);
      return { s, hash: snapHash(s), dist: d.distanceTo(s.camera.position) };
    };
    const plain = run(null), at0 = run(0), half = run(0.5), full = run(1);
    const I = function (r: { s: Sign }): Inner { return inner(r.s); };
    const check = function (what: string, ok: boolean): void { if (!ok) rows.push(st.name + ': ' + what); };
    check('at 0 exactly the usual picture', at0.hash === plain.hash);
    check('half way: no light of the dot yet', I(half).u.uField.value.w === 0);
    check('half way: the camera nearer the dot (or in it already, inside the dive)', half.dist < Math.max(plain.dist * 0.5, 0.0012));
    check('half way: the fur thinned', I(half).u.uKeep.value <= 0.3 + 1e-9);
    check('half way: the totem drawn as the usual picture draws it', I(half).world.visible === I(plain).world.visible);
    check('at 1: the dot\'s light over everything', I(full).u.uField.value.w === 1 && I(full).tunnelShown);
    check('at 1: nothing under it drawn', I(full).world.visible === false);
    check('at 1: the dot lit in its light', Math.abs(full.s.pixels.data[(DOT_ROW * COLS + DOT_COL) * 4] - (I(full).u as unknown as { uFieldHot: { value: THREE.Color } }).uFieldHot.value.r * 0.55) < 1e-6);
  }
  assert.deepEqual(rows, [], '3 states x 8 checks');
});

test('Sign: a move called off in the middle of the show\'s own dive (inside it, and as it comes out and lands) leaves the dive exactly where it would have been', function () {
  // beats at 126 BPM: frame k is beat 0.37 + 0.035 k; the dive runs beats 16 to 32
  const windows: Array<[number, number, number]> = [[560, 680, 760], [840, 900, 950]];
  const n = 1100;
  const A = hashes(126, n, function () { return { dt: 1 / 60, mv: null }; });
  for (const w of windows) {
    const xOf = function (k: number): number { return k < w[0] || k >= w[2] ? -1 : k < w[1] ? (k - w[0]) / (w[1] - w[0]) : (w[2] - k) / (w[2] - w[1]); };
    for (const mm of [{ moment: 'break' as Moment, beats: 8 }, { moment: 'return' as Moment, beats: 3 }]) {
      let moved = false;
      const s = new Sign();
      drive(s, 126, n, function (k) { const x = xOf(k); return { dt: 1 / 60, mv: x < 0 ? null : { moment: mm.moment, exit: 0.6 * x, moveBeats: mm.beats } }; }, function (k) {
        const h = snapHash(s);
        if (xOf(k) > 0 && h !== A[k]) moved = true;
        if (xOf(k) < 0) assert.equal(h, A[k], 'window ' + w.join('-') + ' ' + mm.moment + ': frame ' + k);
      });
      assert.ok(moved, 'window ' + w.join('-') + ': the move showed');
    }
  }
});

test('Sign: the show\'s own clock may fire under its own move (a phrase line, a dive beginning, opening and turning, a breakdown starting or ending): nothing drawn steps past its bound on that frame', function () {
  const BPM = 126, STEP = 126 / 60 / 60;
  // each event: the beat it fires on, the variant the run starts from, the breakdown before and after
  const events: Array<{ name: string; at: number; v0: number; bd?: (beat: number) => boolean }> = [
    { name: 'a phrase line where a dive begins', at: 16, v0: 2 },
    { name: 'a phrase line', at: 16, v0: 0 },
    { name: 'the dive opening (b 1)', at: 17, v0: 2 },
    { name: 'the dive turning its way (b 12)', at: 28, v0: 2 },
    { name: 'a breakdown ending', at: 13.7, v0: 0, bd: function (b) { return b > 6 && b < 13.7; } },
    { name: 'a breakdown beginning', at: 13.7, v0: 0, bd: function (b) { return b >= 13.7; } },
  ];
  const lengths: Array<{ moment: Moment; beats: number }> = [
    { moment: 'break', beats: 8 }, { moment: 'return', beats: 12 / 7 }, { moment: 'return', beats: 3 }, { moment: 'phrase', beats: 2.4 }, { moment: 'drop', beats: 1 },
  ];
  const BOUND = { share: 0.5, colour: 0.12, open: 0.25, hot: 0.15 };
  const xFor = function (m: number): number { let lo = 0, hi = 1; for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (mid * mid * (3 - 2 * mid) < m) lo = mid; else hi = mid; } return (lo + hi) / 2; };
  const bad: string[] = [];
  let runs = 0;
  for (const ev of events) {
    for (const side of ['exit', 'arrive'] as const) {
      for (const L of lengths) {
        if (side === 'exit' && L.moment === 'drop') continue;
        for (const mStar of [0.1, 0.4, 0.8, 1]) {
          // the move runs at its moment's pace and is at mStar on the event's beat (a whole move ends there, then holds)
          const x0 = xFor(mStar);
          const start = side === 'exit' ? ev.at - x0 * L.beats : ev.at - (1 - x0) * L.beats;
          const s = new Sign();
          const si = s as unknown as { u: Record<string, { value: { x: number; y: number; z: number; w: number } & THREE.Color & number }>; tunnelShown: boolean };
          let prev: number[] | null = null, worst = [0, 0, 0, 0];
          drive(s, BPM, Math.round((ev.at + 0.6) / STEP), function (k) {
            const beat = 0.37 + (k + 1) * STEP;
            const bd = ev.bd ? ev.bd(beat) : false;
            // an arriving show is held at arrive 0 before its entrance runs (the leaving show's exit and the mix)
            if (beat < start - (side === 'arrive' ? 2 : 0)) return { dt: 1 / 60, bd, mv: null };
            const x = Math.max(0, Math.min(1, (beat - start) / L.beats));
            return { dt: 1 / 60, bd, mv: side === 'exit' ? { moment: L.moment, exit: x, moveBeats: L.beats } : { moment: L.moment, exit: 0, arrive: x, moveBeats: L.beats } };
          }, function (_k, beat) {
            const u = si.u;
            const fld = u.uField.value as unknown as THREE.Vector4, hot = u.uSignHot.value as unknown as THREE.Color;
            const portal = u.uPortal.value as unknown as THREE.Vector4;
            const on = si.tunnelShown && portal.w > 0.5 && (u.uTC.value as unknown as THREE.Vector4).w > 0;
            const R = portal.z, openR = R <= 14 ? 0 : R >= 260 ? 1 : ((R - 14) / 246) * ((R - 14) / 246) * (3 - 2 * (R - 14) / 246);
            const open = on ? Math.min(openR, u.uOpen ? (u.uOpen.value as unknown as number) : 1) : 0;
            const v = [fld.w, fld.x, fld.y, fld.z, open, on ? hot.r : -1, on ? hot.g : -1, on ? hot.b : -1];
            if (prev && Math.abs(beat - ev.at) < 0.08) {
              worst[0] = Math.max(worst[0], Math.abs(v[0] - prev[0]));
              if (v[0] > 0 && prev[0] > 0) worst[1] = Math.max(worst[1], Math.abs(v[1] - prev[1]), Math.abs(v[2] - prev[2]), Math.abs(v[3] - prev[3]));
              worst[2] = Math.max(worst[2], Math.abs(v[4] - prev[4]));
              if (v[5] >= 0 && prev[5] >= 0) worst[3] = Math.max(worst[3], Math.abs(v[5] - prev[5]), Math.abs(v[6] - prev[6]), Math.abs(v[7] - prev[7]));
            }
            prev = v;
          }, ev.v0);
          runs++;
          const what = ev.name + ', ' + side + ' ' + L.moment + ' ' + L.beats.toFixed(2) + ' beats, at m ' + mStar;
          if (worst[0] > BOUND.share) bad.push(what + ': the light\'s share steps ' + worst[0].toFixed(3));
          if (worst[1] > BOUND.colour) bad.push(what + ': its colour steps ' + worst[1].toFixed(3));
          if (worst[2] > BOUND.open) bad.push(what + ': the dot opens ' + worst[2].toFixed(3) + ' in a frame');
          if (worst[3] > BOUND.hot) bad.push(what + ': the dot\'s disc steps ' + worst[3].toFixed(3));
        }
      }
    }
  }
  assert.equal(runs, 6 * 9 * 4);
  assert.deepEqual(bad.slice(0, 12), [], bad.length + ' of ' + runs + ' runs');
});

// ---------------------------------------------------------------------------------------------------------
// The fur (bead al-b3t): locks that move as physics would. The totem's sway and bob are known functions of the page's
// clock and the beat, so the fur's answer (two damped springs to the apparent gravity in the bar's frame) is computed
// in closed form from the last RESP_N steps of that motion: a function of the frame, nothing kept from frame to frame.
// The claims: it hangs still at rest, settles after a stop, is the same at 60 and 120 frames a second, finite at any
// dt, tips later than roots, long fur more than short; it keeps nothing (seen again it is the show simply playing); and
// no point of it goes through the bar, the faces of dots or the pole.

type PoseFn = (t: number, beat: number, e: THREE.Euler, q: THREE.Quaternion, p: THREE.Vector3) => void;
const showPose: PoseFn = function (t, beat, e, q, p) { totemPose(t, beat, 0, 0.85, e, q, p); };
/** The totem's gravity in its own frame at a pose, in g. */
function gravityIn(pose: PoseFn, t: number, beat: number): THREE.Vector3 {
  const q = new THREE.Quaternion(), p = new THREE.Vector3();
  pose(t, beat, new THREE.Euler(), q, p);
  return new THREE.Vector3(0, -1, 0).applyQuaternion(q.invert());
}
/** A lock's tip tilt (a tangent: the shader's lockAt, its answer at s = 1 without the crimp) for rest direction d. */
function tipTilt(m: FurMotion, c: number, d: THREE.Vector3, root: THREE.Vector3, L: number): THREE.Vector3 {
  const G = m.b2[c].clone().sub(m.w2[c].clone().cross(root));
  const along = G.dot(d);
  return G.sub(d.clone().multiplyScalar(along)).multiplyScalar(FUR_SAG * L);
}

test('Sign: the fur moves as physics would: still at rest, settles after a stop, the same at 60 and 120 frames a second, finite at any dt, tips later than roots, long locks more than short', function () {
  const rows: Array<[string, boolean, string]> = [];
  const BPS = 126 / 60;
  // ---- at rest: the answer is gravity in the bar's frame, exactly, every frame (no jitter, no drift) ----
  {
    const still: PoseFn = function (_t, _b, e, q, p) { showPose(3.7, 7.77, e, q, p); };
    const m = new FurMotion();
    const g = gravityIn(still, 0, 0);
    let worst = 0, first = '', same = true;
    for (let k = 0; k < 600; k++) {
      m.answer(k / 60, k / 60 * BPS, 126, still);
      for (let c = 0; c < 2; c++) {
        worst = Math.max(worst, m.b1[c].distanceTo(g), m.b2[c].distanceTo(g), m.w1[c].length(), m.w2[c].length());
      }
      const h = [m.b1, m.b2, m.w1, m.w2].map(function (v) { return v.map(function (x) { return x.toArray().join(','); }).join(';'); }).join('|');
      if (k === 0) first = h; else if (h !== first) same = false;
    }
    rows.push(['at rest it hangs as gravity pulls it', worst < 1e-12, worst.toExponential(2)]);
    rows.push(['at rest nothing changes from frame to frame', same, '']);
  }
  // ---- a sudden stop: it swings on, decays, and from one window after the stop it is still ----
  {
    const T0 = 6.0;
    const stop: PoseFn = function (t, beat, e, q, p) { if (t > T0) { beat = T0 * BPS; t = T0; } showPose(t, beat, e, q, p); };
    const g = gravityIn(stop, T0, T0 * BPS);
    const m = new FurMotion();
    let early = 0, late = 0, turns = 0, prevSide = 0, prevH = '', stillAfter = true, after = 0;
    for (let k = 0; k <= 180; k++) {
      const t = T0 + k / 60;
      m.answer(t, t * BPS, 126, stop);
      for (let c = 0; c < 2; c++) {
        const dev = m.b2[c].clone().sub(g).length() + m.w2[c].length() * 0.5;
        if (t - T0 <= 0.4) early = Math.max(early, dev);
        if (t - T0 >= 1.0 && t - T0 < RESP_N * RESP_DT) late = Math.max(late, dev);
      }
      const side = Math.sign(m.b2[1].clone().sub(g).x);
      if (k > 0 && side !== 0 && prevSide !== 0 && side !== prevSide) turns++;
      if (side !== 0) prevSide = side;
      if (t - T0 > RESP_N * RESP_DT + RESP_DT) {
        const h = m.b2[1].toArray().join(',') + m.b1[0].toArray().join(',');
        if (after > 0 && h !== prevH) stillAfter = false;
        prevH = h; after++;
      }
    }
    rows.push(['after a stop it swings past (the long locks turn back at least twice)', turns >= 2, turns + ' turns']);
    rows.push(['after a stop the swing decays (1 s on, under a fifth of the first 0.4 s)', late < early / 5, late.toFixed(4) + ' of ' + early.toFixed(4)]);
    rows.push(['one window after a stop it is still', stillAfter && after > 10, after + ' frames']);
  }
  // ---- the same show at 60 and at 120 frames a second: the fur's motion the same at the same moment ----
  {
    const a = new Sign(), b = new Sign();
    a.enter(); b.enter();
    let differ = -1;
    for (let k = 0; k < 1200 && differ < 0; k++) {
      const fa = furFrame(k / 60, 1 / 60);
      updateShared(fa); a.update(fa);
      for (const kk of [2 * k - 1, 2 * k]) { if (kk < 0) continue; const fb = furFrame(kk / 120, 1 / 120); updateShared(fb); b.update(fb); }
      if (furMotionOf(a) !== furMotionOf(b)) differ = k;
    }
    rows.push(['the whole show at 60 and at 120 frames a second: the same', differ < 0, differ < 0 ? '' : 'frame ' + differ]);
  }
  // ---- the whole show for four minutes (14,400 frames) at any dt (0, 3 s stalls, up to 0.1 s): finite, bounded ----
  {
    const s = new Sign();
    const R = (function () { let x = 7; return function () { x = (x * 16807) % 2147483647; return x / 2147483647; }; })();
    let bad: string | null = null, maxG = 0;
    const fm = (s as unknown as { furMotion: FurMotion }).furMotion;
    play(s, 240, { track: [['peak', 200], ['breakdown', 100], ['drop', 16], ['peak', 1e9]], dt: function (n) { return n % 997 === 500 ? 3 : n % 13 === 0 ? 0 : R() * 0.1; }, each: function () {
      for (let c = 0; c < 2; c++) maxG = Math.max(maxG, fm.b1[c].length(), fm.b2[c].length());
      if (!bad) bad = nonFinite(s);
    } });
    rows.push(['14,400 frames at any dt, stalls and dt 0: finite', bad === null, String(bad)]);
    rows.push(['... and the apparent gravity bounded (under 4 g)', maxG < 4, maxG.toFixed(2) + ' g']);
  }
  // ---- tips later than roots; long locks more than short ----
  {
    // the tips' half (stage 2) peaks later after a jolt than the roots' half (stage 1)
    const T0 = 6.0;
    const jolt: PoseFn = function (t, beat, e, q, p) { showPose(T0, T0 * BPS, e, q, p); if (t > T0 && t < T0 + 0.05) p.y += 0.02; };
    const g = gravityIn(jolt, T0, 0);
    const m = new FurMotion();
    const peak = [[0, 0], [0, 0]], at = [[0, 0], [0, 0]];
    for (let k = 0; k <= 120; k++) {
      const t = T0 + k / 120;
      m.answer(t, t * BPS, 126, jolt);
      for (let c = 0; c < 2; c++) {
        const d1 = m.b1[c].clone().sub(g).length(), d2 = m.b2[c].clone().sub(g).length();
        if (d1 > peak[c][0]) { peak[c][0] = d1; at[c][0] = t; }
        if (d2 > peak[c][1]) { peak[c][1] = d2; at[c][1] = t; }
      }
    }
    rows.push(['after a jolt the tips peak later than the roots (the bar\'s fur)', at[0][1] > at[0][0] + 0.01, (at[0][0] - T0).toFixed(3) + ' s, ' + (at[0][1] - T0).toFixed(3) + ' s']);
    rows.push(['after a jolt the tips peak later than the roots (the long locks)', at[1][1] > at[1][0] + 0.01, (at[1][0] - T0).toFixed(3) + ' s, ' + (at[1][1] - T0).toFixed(3) + ' s']);
    // over the show's beats a long lock of the pole swings further than a short lock of the bar's front
    const pole = { c: 1, d: new THREE.Vector3(0.3, -1, 0).normalize(), r: new THREE.Vector3(0.026, -0.4, GEOM.POLE_Z), L: 0.15 };
    const front = { c: 0, d: new THREE.Vector3(0, 0.6, 0.8), r: new THREE.Vector3(0.2, GEOM.WIN_Y + 0.015, 0.002), L: 0.05 };
    const swing = function (l: typeof pole): number {
      const mm = new FurMotion();
      let lo = 1e9, hi = -1e9;
      for (let k = 0; k < 240; k++) {
        const t = 10 + k / 60;
        mm.answer(t, t * BPS, 126, showPose);
        const x = tipTilt(mm, l.c, l.d, l.r, l.L).length();
        lo = Math.min(lo, x); hi = Math.max(hi, x);
      }
      return hi - lo;
    };
    const sp = swing(pole), sf = swing(front);
    rows.push(['over the beats a long lock swings further than a short one', sp > 2 * sf, sp.toFixed(3) + ' vs ' + sf.toFixed(3)]);
  }
  // ---- the shader reads it as tested: the tilt towards the apparent gravity across a lock, by its length ----
  {
    const fs = (new Sign() as unknown as { furMat: THREE.ShaderMaterial }).furMat.vertexShader;
    rows.push(['the shader: a lock feels the springs\' answer, root half to tip half', /vec3 G = mix\(uB1\[c\] - cross\(uW1\[c\], aRoot\), uB2\[c\] - cross\(uW2\[c\], aRoot\), s\);/.test(fs), '']);
    rows.push(['the shader: it tilts by the answer across it, times its length', /vec3 tilt = \(G - aDir \* along [^;]*\) \* \(uSag \* L \* aQ\.z\);/.test(fs), '']);
  }
  const bad = rows.filter(function (r) { return !r[1]; }).map(function (r) { return r[0] + ' (' + r[2] + ')'; });
  assert.deepEqual(bad, [], rows.length + ' claims');
});

/** The frame of the music at time t, 126 BPM from beat 0.37 (t and beat not summed: two runs meet at the same frame). */
function furFrame(t: number, dt: number): Frame {
  const beat = 0.37 + t * 126 / 60, bi = Math.floor(beat), ph = beat - bi;
  const prev = Math.floor(beat - Math.max(dt, 1 / 60) * 126 / 60);
  const onBeat = bi > prev;
  const a = audio({
    time: t, dt, bpm: 126, beatPos: beat, beatPhase: ph, beatIndex: bi, beatInBar: bi % 4, barPhase: ((bi % 4) + ph) / 4,
    beat: Math.exp(-ph * 5), kick: Math.exp(-ph * 4), bass: 0.8, mid: 0.5, high: 0.4, intensity: 0.85, onBeat,
    onBar: onBeat && bi % 4 === 0, onPhrase: onBeat && bi % 16 === 0,
  });
  return Object.assign({ audio: a, t, beats: beat, travel: beat, dt, colors, variant: 2 + Math.floor(beat / 16), story: told('peak', beat, 'drop') }, AT_REST) as Frame;
}

/** The fur's motion as the shader gets it (main's uSwing and uGrav before al-b3t; the springs' answers after). */
function furMotionOf(s: Sign): string {
  const u = (s as unknown as { furMat: THREE.ShaderMaterial }).furMat.uniforms;
  const keys = Object.keys(u).filter(function (k) { return /^u(Swing|Grav|B1|B2|W1|W2)$/.test(k); }).sort();
  assert.ok(keys.length > 0, 'the fur\'s motion uniforms');
  return keys.map(function (k) {
    const v = u[k].value as THREE.Vector3 | THREE.Vector3[];
    return k + '=' + (Array.isArray(v) ? v.map(function (x) { return x.toArray().join(','); }).join(';') : v.toArray().join(','));
  }).join(' ');
}

test('Sign: the fur keeps nothing from frame to frame: seen again after a gap (with or without enter()), after a 3 s stall in one frame, or after frames of dt 0, it moves exactly as a show that never stopped', function () {
  const motion = furMotionOf;
  const N = 900;
  const A: string[] = [];
  const a = new Sign();
  a.enter();
  for (let k = 0; k < N; k++) { const f = furFrame(k / 60, 1 / 60); updateShared(f); a.update(f); A.push(motion(a)); }
  const cases: Array<{ name: string; skip: (k: number) => boolean; dt: (k: number) => number; enterAt?: number }> = [
    { name: 'unseen for 2 s, back with no enter()', skip: function (k) { return k >= 300 && k < 420; }, dt: function () { return 1 / 60; } },
    { name: 'unseen for 2 s, back with enter()', skip: function (k) { return k >= 300 && k < 420; }, dt: function () { return 1 / 60; }, enterAt: 420 },
    { name: 'a stall of 3 s in one frame', skip: function (k) { return k >= 300 && k < 479; }, dt: function (k) { return k === 479 ? 3 : 1 / 60; } },
    { name: 'frames of dt 0', skip: function () { return false; }, dt: function (k) { return k % 7 === 3 ? 0 : 1 / 60; } },
  ];
  const bad: string[] = [];
  for (const c of cases) {
    const s = new Sign();
    s.enter();
    for (let k = 0; k < N; k++) {
      if (c.skip(k)) continue;
      if (c.enterAt === k) s.enter();
      const f = furFrame(k / 60, c.dt(k));
      updateShared(f);
      s.update(f);
      if (k >= 300 && motion(s) !== A[k]) { bad.push(c.name + ': frame ' + k); break; }
    }
  }
  assert.deepEqual(bad, []);
});

test('Sign: no point of the fur goes through the bar, the faces of dots or the pole: every lock and stray fibre ends in keepOut, whose measures are the grid\'s', function () {
  const G = GEOM;
  const s = new Sign();
  const sc = s as unknown as { furMat: THREE.ShaderMaterial; fuzzMat: THREE.ShaderMaterial };
  const rows: Array<[string, boolean, string]> = [];
  for (const [name, m] of [['the locks', sc.furMat], ['the stray fibres', sc.fuzzMat]] as Array<[string, THREE.ShaderMaterial]>) {
    rows.push([name + ': every point of a lock is kept out', /return keepOut\(aRoot \+ dir \* \(L \* s\) \+ cr\);/.test(m.vertexShader) && /vec3 P = lockAt\(s, t1, t2, lean\);/.test(m.vertexShader), '']);
  }
  const vs = sc.furMat.vertexShader;
  const num = function (re: RegExp): number[] { const r = re.exec(vs); return r ? r.slice(1).map(Number) : [NaN]; };
  const box = num(/vec3 h = vec3\(([-\d.]+), ([-\d.]+), ([-\d.]+)\);/);
  const ctr = num(/vec3 c = vec3\(0\.0, 0\.0, ([-\d.]+)\);/);
  const win = num(/bool inWin = abs\(P\.x\) < ([\d.]+) && abs\(P\.y\) < ([\d.]+);/);
  const slab = num(/\(P\.z > 0\.0 && P\.z < ([\d.]+)\) \|\| \(P\.z < ([-\d.]+) && P\.z > ([-\d.]+)\)/);
  const pole = num(/vec2 rp = P\.xz - vec2\(0\.0, ([-\d.]+)\);/).concat(num(/float rk = P\.y < ([-\d.]+) \? ([\d.]+) : ([\d.]+);/), num(/&& P\.y < ([\d.]+) && rl < rk\)/));
  const close = function (a: number, b: number): boolean { return Math.abs(a - b) < 1e-4; };
  rows.push(['the bar: its body and the gap', close(box[0], G.BAR_X + G.FUR_GAP) && close(box[1], G.BAR_Y + G.FUR_GAP) && close(box[2], -G.BAR_BACK / 2 + G.FUR_GAP) && close(ctr[0], G.BAR_BACK / 2), box.join(',') + ' @ ' + ctr[0]]);
  rows.push(['the faces: the windows of dots', close(win[0], G.WIN_X) && close(win[1], G.WIN_Y), win.join(',')]);
  rows.push(['the faces: the clear space in front of each', close(slab[0], G.FACE_CLEAR) && close(slab[1], G.BAR_BACK) && close(slab[2], G.BAR_BACK - G.FACE_CLEAR), slab.join(',')]);
  rows.push(['the pole, the pipe below it, the cable round that', close(pole[0], G.POLE_Z) && close(pole[1], G.CABLE_TOP) && close(pole[2], G.CABLE_OUT + G.FUR_GAP) && close(pole[3], G.POLE_R + G.FUR_GAP) && close(pole[4], G.POLE_TOP), pole.join(',')]);
  // keepOut as the shader has it (its three steps with the numbers read above), over points all round the totem:
  // nothing it returns is inside the bar, in front of a window of dots, or inside the pole
  const keep = function (P: THREE.Vector3): THREE.Vector3 {
    const q = P.clone().sub(new THREE.Vector3(0, 0, ctr[0]));
    const pen = [box[0] - Math.abs(q.x), box[1] - Math.abs(q.y), box[2] - Math.abs(q.z)];
    if (pen[0] > 0 && pen[1] > 0 && pen[2] > 0) {
      if (pen[0] < pen[1] && pen[0] < pen[2]) q.x = q.x < 0 ? -box[0] : box[0];
      else if (pen[1] < pen[2]) q.y = q.y < 0 ? -box[1] : box[1];
      else q.z = q.z < 0 ? -box[2] : box[2];
      P = q.add(new THREE.Vector3(0, 0, ctr[0]));
    }
    if (Math.abs(P.x) < win[0] && Math.abs(P.y) < win[1] && ((P.z > 0 && P.z < slab[0]) || (P.z < slab[1] && P.z > slab[2]))) P.y = P.y < 0 ? -win[1] : win[1];
    const rx = P.x, rz = P.z - pole[0], rl = Math.hypot(rx, rz);
    const rk = P.y < pole[1] ? pole[2] : pole[3];
    if ((P.y < -box[1] + G.FUR_GAP || P.y > box[1] - G.FUR_GAP) && P.y < pole[4] && rl < rk) {
      const k = rk / Math.max(rl, 1e-5);
      P.x = rx * k; P.z = pole[0] + rz * k;
    }
    return P;
  };
  const R = (function () { let x = 3; return function () { x = (x * 16807) % 2147483647; return x / 2147483647; }; })();
  // the pole and, below the fur, the bare pipe it runs on as (down to the pipe's end) with the cable wound round it
  // (its whole round, from the cable's top down): points from above the bar to well below the longest hanging lock
  let inBar = 0, inFace = 0, inPole = 0, inCable = 0;
  for (let i = 0; i < 200000; i++) {
    const P = keep(new THREE.Vector3((R() - 0.5) * 1.3, -1.4 + R() * 1.65, -0.12 + R() * 0.2));
    const e = 1e-9;
    if (Math.abs(P.x) < G.BAR_X - e && Math.abs(P.y) < G.BAR_Y - e && P.z < -e && P.z > G.BAR_BACK + e) inBar++;
    if (Math.abs(P.x) < G.WIN_X - e && Math.abs(P.y) < G.WIN_Y - e && ((P.z > e && P.z < G.FACE_CLEAR - e) || (P.z < G.BAR_BACK - e && P.z > G.BAR_BACK - G.FACE_CLEAR + e))) inFace++;
    const rr = Math.hypot(P.x, P.z - G.POLE_Z);
    if (P.y > G.PIPE_BOTTOM && P.y < G.POLE_TOP && rr < G.POLE_R - e) inPole++;
    if (P.y < G.CABLE_TOP && P.y > G.PIPE_BOTTOM && rr < G.CABLE_OUT - e) inCable++;
  }
  rows.push(['200,000 points round the totem kept out: none in the bar', inBar === 0, String(inBar)]);
  rows.push(['... none in front of a window of dots', inFace === 0, String(inFace)]);
  rows.push(['... none in the pole or the bare pipe below the fur', inPole === 0, String(inPole)]);
  rows.push(['... none in the cable wound round the pipe', inCable === 0, String(inCable)]);
  // the crimp is drawn, not aliased: every fur mesh has at least three segments a wave of its waviest lock (fewer
  // and the ribbon folds back on itself, segment against segment)
  for (const [name, m] of [['the locks', sc.furMat], ['the stray fibres', sc.fuzzMat]] as Array<[string, THREE.ShaderMaterial]>) {
    const g = (s.scene.getObjectByProperty('material', m) as THREE.Mesh).geometry as THREE.InstancedBufferGeometry;
    const seg = g.getAttribute('position').count / 2 - 1;
    const q = g.getAttribute('aQ');
    let waves = 0;
    for (let i = 0; i < q.count; i++) waves = Math.max(waves, q.getX(i));
    rows.push([name + ': at least three segments a wave of the crimp', seg >= 3 * waves, seg + ' segments, ' + waves.toFixed(2) + ' waves']);
  }
  const bad = rows.filter(function (r) { return !r[1]; }).map(function (r) { return r[0] + ' (' + r[2] + ')'; });
  assert.deepEqual(bad, [], rows.length + ' rows');
});

// The fur round the bar's edges, ends and corners (Afik, 2026-12-01: "corners need to be fuzzy too, right now corners
// are relatively bald"). Every lock and stray fibre of the bar's fur as the code roots and points it (its straight
// centre line at rest, its width times its length), measured two ways:
// - the pile: how much fur lies 5 to 40 mm out of the bar's box, region by region, over that region's share of the
//   shell's volume. A region is which of |P - c| - h are out: one (a face: the top, the bottom, an end, the frame round
//   the dots; the dots' own column is left out, they stay clear), two (an edge: a long one, or one of an end's four),
//   three (a corner). An edge is three sectors round it and a corner four (its diagonal and towards each of its three
//   faces): the fuzz must stand out in every direction of it, as real fur does where faces meet, so each counts as its
//   worst sector. The middle third of the bar's depth over the top, the bottom and the ends is a region of its own: a
//   pile combed both ways parts there in a bald line. Mirror twins (the four long edges, the eight corners, ...) are averaged: one 50 mm edge's sector
//   holds a few locks only.
// - the outline from the crowd's side (the bar seen face on): how much fur covers a band 20 to 70 mm out of the bar's
//   outline, round each corner (three sectors, the four corners averaged) and beyond each end, against along the bar.
test('Sign: every edge, end and corner of the bar is as fuzzy as its faces, its fur standing out in every direction round each corner, and the frame beside the dots as furry as above and below them', function () {
  const G = GEOM;
  const s = new Sign();
  const sc = s as unknown as { furMat: THREE.ShaderMaterial; fuzzMat: THREE.ShaderMaterial };
  const D1 = 0.005, D2 = 0.04;
  const C = [0, 0, G.BAR_BACK / 2], H = [G.BAR_X, G.BAR_Y, -G.BAR_BACK / 2];
  const sgn = function (x: number): string { return x > 0 ? '+' : '-'; };
  // a point's region and its mirror twins' class (the region's name without its sides)
  const region = function (P: number[]): string | null {
    const q = [0, 1, 2].map(function (i) { return Math.max(Math.abs(P[i] - C[i]) - H[i], 0); });
    const out = [0, 1, 2].filter(function (i) { return q[i] > 0; });
    const d = Math.hypot(q[0], q[1], q[2]);
    if (!out.length || d < D1 || d > D2) return null;
    const side = [0, 1, 2].map(function (i) { return sgn(P[i] - C[i]); });
    if (out.length === 1) {
      // the top, the bottom and the ends are 50 mm deep: their middle third is where a pile combed both ways would part
      const middle = Math.abs(P[2] - C[2]) < H[2] / 3 ? ' middle' : '';
      if (out[0] === 0) return 'end face' + middle + ' ' + side[0];
      if (out[0] === 1) return (side[1] === '+' ? 'top' : 'bottom') + middle;
      if (Math.abs(P[0]) < G.WIN_X && Math.abs(P[1]) < G.WIN_Y) return null;
      return (Math.abs(P[0]) < G.WIN_X ? 'frame above/below ' : 'frame beside ' + side[0]) + side[2];
    }
    if (out.length === 2) {
      const sec = Math.min(2, Math.floor(Math.atan2(q[out[1]], q[out[0]]) / (Math.PI / 2) * 3));
      return (out[0] === 1 ? 'long edge ' : 'end edge ') + out.map(function (i) { return side[i] + 'xyz'[i]; }).join('') + ' sector ' + sec;
    }
    const n = q.map(function (x) { return x / d; });
    return 'corner ' + side.join('') + (Math.min(n[0], n[1], n[2]) > 0.42 ? ' diagonal' : ' towards ' + 'xyz'[n.indexOf(Math.max(n[0], n[1], n[2]))]);
  };
  const twins = function (k: string): string { return k.replace(/[+-]/g, '').replace(/\s+/g, ' ').trim(); };
  // the outline face on: cells of a 2 mm grid over x, y round the bar
  const CELL = 0.002, PAD = 0.08, B1 = 0.02, B2 = 0.07;
  const nu = Math.ceil(2 * (H[0] + PAD) / CELL), nv = Math.ceil(2 * (H[1] + PAD) / CELL);
  const cover = new Float64Array(nu * nv);
  const fur: Record<string, number> = {};
  for (const mat of [sc.furMat, sc.fuzzMat]) {
    const g = (s.scene.getObjectByProperty('material', mat) as THREE.Mesh).geometry as THREE.InstancedBufferGeometry;
    const root = g.getAttribute('aRoot'), dir = g.getAttribute('aDir'), p = g.getAttribute('aP'), q = g.getAttribute('aQ');
    for (let i = 0; i < root.count; i++) {
      if (q.getY(i) > 0.5) continue;                       // the bar's fur (not the pole's or its tuft)
      const L = p.getX(i), M = 48, w = p.getW(i);
      const seen = Math.hypot(dir.getX(i), dir.getY(i));    // its length as seen face on, a share of its length
      for (let k = 0; k < M; k++) {
        const t = L * (k + 0.5) / M;
        const P = [root.getX(i) + dir.getX(i) * t, root.getY(i) + dir.getY(i) * t, root.getZ(i) + dir.getZ(i) * t];
        const r = region(P);
        if (r) fur[r] = (fur[r] || 0) + w * L / M;
        const cu = Math.floor((P[0] + H[0] + PAD) / CELL), cv = Math.floor((P[1] + H[1] + PAD) / CELL);
        if (cu >= 0 && cv >= 0 && cu < nu && cv < nv) cover[cv * nu + cu] += w * seen * L / M / (CELL * CELL);
      }
    }
  }
  // each region's volume: the cells of a 2.5 mm grid round the bar whose centres are in it
  const vol: Record<string, number> = {};
  const cell = 0.0025;
  const n = [0, 1, 2].map(function (i) { return Math.ceil(2 * (H[i] + D2) / cell); });
  for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) {
    const r = region([(i + 0.5) * cell - H[0] - D2, (j + 0.5) * cell - H[1] - D2, C[2] + (k + 0.5) * cell - H[2] - D2]);
    if (r) vol[r] = (vol[r] || 0) + cell * cell * cell;
  }
  const cls: Record<string, number[]> = {};
  for (const k of Object.keys(vol)) (cls[twins(k)] = cls[twins(k)] || []).push((fur[k] || 0) / vol[k]);
  const mean = function (a: number[]): number { return a.reduce(function (x, y) { return x + y; }, 0) / a.length; };
  const face = (mean(cls['top']) + mean(cls['bottom'])) / 2;
  const middle = Math.min(mean(cls['top middle']), mean(cls['bottom middle']), mean(cls['end face middle']));
  const worst = function (prefix: string): [number, string, number] {
    let w = Infinity, at = '', twinsN = 0;
    for (const c of Object.keys(cls)) if (c.startsWith(prefix) && mean(cls[c]) < w) { w = mean(cls[c]); at = c; twinsN = cls[c].length; }
    return [w, at, twinsN];
  };
  const rows: Array<[string, boolean, string]> = [
    ['the pile: the top and the bottom alike', Math.abs(mean(cls['top']) / mean(cls['bottom']) - 1) < 0.15, (mean(cls['top']) / face).toFixed(2) + ' / ' + (mean(cls['bottom']) / face).toFixed(2)],
  ];
  const above = mean(cls['frame above/below']), beside = worst('frame beside');
  rows.push(['the pile: the frame beside the dots, as above and below them', cls['frame above/below'].length === 2 && beside[2] === 4 && beside[0] >= 0.7 * above, (beside[0] / above).toFixed(2) + ' of above and below']);
  rows.push(['the pile: no parting along the middle of the bar\'s depth (the top, the bottom, the ends)', middle >= 0.7 * face, (middle / face).toFixed(2) + ' of the faces at worst']);
  for (const [name, prefix, parts, twinsN] of [['the long edges', 'long edge', 3, 4], ['the ends', 'end face', 2, 2], ['the ends\' edges along the bar\'s depth', 'end edge xy', 3, 4], ['the ends\' edges along its height', 'end edge xz', 3, 4], ['the corners', 'corner', 4, 8]] as Array<[string, string, number, number]>) {
    const w = worst(prefix);
    const nParts = Object.keys(cls).filter(function (c) { return c.startsWith(prefix); }).length;
    rows.push(['the pile: ' + name + ', every part as fuzzy as the faces', nParts === parts && w[2] === twinsN && w[0] >= 0.7 * face, (w[0] / face).toFixed(2) + ' of the faces at worst (' + w[1] + ', ' + nParts + ' parts of ' + w[2] + ' twins)']);
  }
  // the outline face on: along the bar (above and below it), beyond its ends, round its corners (by sector)
  const band: Record<string, number[]> = {};
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const u = (i + 0.5) * CELL - H[0] - PAD, v = (j + 0.5) * CELL - H[1] - PAD;
    const qu = Math.abs(u) - H[0], qv = Math.abs(v) - H[1];
    const d = Math.hypot(Math.max(qu, 0), Math.max(qv, 0));
    if (d < B1 || d > B2) continue;
    const key = qu > 0 && qv > 0 ? 'corner sector ' + Math.min(2, Math.floor(Math.atan2(qv, qu) / (Math.PI / 2) * 3)) : qu > 0 ? 'end' : 'along';
    (band[key] = band[key] || []).push(cover[j * nu + i]);
  }
  const along = mean(band['along']);
  let cw = Infinity, cat = '';
  for (const k of Object.keys(band)) if (k.startsWith('corner') && mean(band[k]) < cw) { cw = mean(band[k]); cat = k; }
  rows.push(['the outline face on: beyond the ends, as along the bar', mean(band['end']) >= 0.7 * along, (mean(band['end']) / along).toFixed(2) + ' of along it']);
  rows.push(['the outline face on: round the corners, every way, as along the bar', cw >= 0.7 * along, (cw / along).toFixed(2) + ' of along it at worst (' + cat + ')']);
  const bad = rows.filter(function (r) { return !r[1]; }).map(function (r) { return r[0] + ' (' + r[2] + ')'; });
  assert.deepEqual(bad, [], rows.length + ' rows');
});
