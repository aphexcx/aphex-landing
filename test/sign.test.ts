// Sign: the sign's dots are the firmware's (its two fonts and its invaders, byte for byte), its text reads the
// right way round from every camera of the show, its figures keep to the music's clock, and update() never throws
// and keeps every uniform finite whatever the page feeds it.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  COLS, COUNT_X, DOT_COL, DOT_ROW, ENEMY1, FIG, FONT_CHONK, FONT_STD, GEOM, ICON_W, POSES, ROWS, ROW_PITCH, Sign, SignPixels,
  WAY, WORDS, divesOn, dotPosition, figureFor, glyphColumn, logoDots, poseFor, signHue, textWidth, wayFor,
} from '../src/visualizer/scenes/sign';
import { Colors, Frame, updateShared } from '../src/visualizer/scene';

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

test('Sign: the word list holds the one word, and every phrase shows it for most of the phrase', function () {
  assert.deepEqual(WORDS, ['APHEX']);
  for (let v = 0; v < 56; v++) {
    for (const calm of [false, true]) {
      const way = wayFor(v, calm);
      assert.ok(way >= 0 && way <= WAY.DIVE, 'a way for ' + v);
      const fig = figureFor(v, calm);
      // a figure only plays in the phrase's last bar: the word is on the bar for 12 of 16 beats at least
      assert.ok(fig === FIG.NONE || fig <= FIG.STARS);
    }
    // the countdown is the bar before the dive's phrase: APHEX slams in on the one as the camera rushes in
    if (figureFor(v, false) === FIG.COUNTDOWN) assert.ok(divesOn(v + 1), 'countdown at ' + v + ' leads into the dive');
    if (divesOn(v)) assert.equal(wayFor(v, false), WAY.SLAM);
  }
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

interface Run { frames: number; dives: number; diveStarts: number[]; diveFrames: number; maxStep: number; bad: string | null }

/** Plays the scene on a clock: 126 BPM, phrases bumping the variant, a breakdown and a drop if asked. */
function play(s: Sign, secs: number, opts: { v0?: number; bdFrom?: number; bdTo?: number; dt?: (n: number) => number; each?: (s: Sign, beat: number) => void; pull?: number } = {}): Run {
  s.enter();
  let beat = 0, t = 0, variant = opts.v0 || 0, lastInt = -1, origin = 0;
  const run: Run = { frames: 0, dives: 0, diveStarts: [], diveFrames: 0, maxStep: 0, bad: null };
  const prev = new THREE.Vector3();
  let had = false, was = false;
  const n = Math.round(secs * 60);
  for (let i = 0; i < n; i++) {
    const dt = opts.dt ? opts.dt(i) : 1 / 60;
    t += dt;
    const before = beat;
    // the engine's clock is pulled back (or pushed on) a little while the kicks lag (or lead): audio.ts's step
    beat += dt * 126 / 60 - (opts.pull || 0) * dt;
    const bd = opts.bdFrom !== undefined && beat >= opts.bdFrom && beat < (opts.bdTo === undefined ? 1e9 : opts.bdTo);
    let onDrop = false;
    if (opts.bdTo !== undefined && before < opts.bdTo && beat >= opts.bdTo) { onDrop = true; beat = Math.round(beat); origin = beat; lastInt = beat - 1; }
    const bi = Math.floor(beat);
    const onBeat = bi > lastInt;
    if (onBeat) lastInt = bi;
    const rel = Math.floor(beat - origin);
    const onPhrase = onBeat && ((rel % 16) + 16) % 16 === 0 && i > 0;
    if (onPhrase) variant++;
    const ph = beat - bi;
    const a = audio({
      time: t, dt, bpm: 126, beatPos: beat, beatPhase: ph, beatIndex: rel, beatInBar: ((rel % 4) + 4) % 4,
      barPhase: ((((rel % 4) + 4) % 4) + ph) / 4, beat: Math.exp(-ph * 5), kick: bd ? 0 : Math.exp(-ph * 4),
      bass: bd ? 0.2 : 0.8, mid: 0.5, high: 0.4, intensity: bd ? 0.2 : 0.85, dropFlash: onDrop ? 1 : 0, breakdown: bd,
      onBeat, onBar: onBeat && rel % 4 === 0, onPhrase, onDrop,
    });
    const f: Frame = { audio: a, t, beats: beat, travel: beat, dt, colors, variant };
    updateShared(f);
    s.update(f);
    run.frames++;
    const diving = (s as unknown as { diving: boolean }).diving;
    if (diving) run.diveFrames++;
    if (diving && !was) { run.dives++; run.diveStarts.push(beat); }
    was = diving;
    const vis = (s as unknown as { world: THREE.Group }).world.visible;
    if (had && vis && dt < 0.05) run.maxStep = Math.max(run.maxStep, prev.distanceTo(s.camera.position) / dt);
    had = vis;
    prev.copy(s.camera.position);
    if (opts.each) opts.each(s, beat);
    if (!run.bad) run.bad = nonFinite(s);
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
    const f: Frame = { audio: audio({}), t: 0, beats: 0, travel: 0, dt: 0, colors, variant: 0 };
    updateShared(f);
    s.update(f);
  }
  assert.equal(nonFinite(s), null);
  s.resize(1, 1);
  s.resize(3840, 2160);
});

test('Sign update(): seven minutes of phrases, a breakdown, a drop and stalls: finite, dives on the clock, the totem most of the time', function () {
  const s = new Sign();
  const r = play(s, 420, { v0: 2, bdFrom: 300, bdTo: 380, dt: function (n) { return n % 1201 === 600 ? 0.5 : 1 / 60; } });
  assert.equal(r.bad, null);
  assert.ok(r.dives >= 8, 'dives: ' + r.dives);
  // every dive starts on a phrase's one (the music's beat), never in the breakdown
  for (const b of r.diveStarts) {
    assert.ok(Math.abs(b - Math.round(b)) < 0.05, 'dive at beat ' + b);
    assert.ok(!(b >= 300 && b < 380), 'no dive in the breakdown: ' + b);
  }
  // the totem owns at least two thirds of the time
  assert.ok(r.diveFrames / r.frames < 1 / 3, 'share in dives ' + (r.diveFrames / r.frames).toFixed(3));
  // a held camera: never faster than a rush (metres a second) while the totem is drawn
  assert.ok(r.maxStep < 12, 'camera speed ' + r.maxStep.toFixed(2) + ' m/s');
});

test('Sign: the bar\'s right, up and facing make a right-handed frame, and every camera of the show sees its dots the right way round', function () {
  const s = new Sign();
  const totem = (s as unknown as { totem: THREE.Group }).totem;
  const check = function (what: string): void {
    totem.updateMatrixWorld(true);
    const m = totem.matrixWorld;
    const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3();
    m.extractBasis(x, y, z);
    assert.ok(new THREE.Matrix3().setFromMatrix4(m).determinant() > 0.99, what + ': right-handed');
    const centre = new THREE.Vector3().setFromMatrixPosition(m);
    const cam = s.camera;
    cam.updateMatrixWorld(true);
    assert.ok(z.dot(new THREE.Vector3().subVectors(cam.position, centre)) > 0, what + ': the camera faces the dots');
    // the first column (x -1) left of the last (x +1) on screen, and the top row above the bottom row
    const l = new THREE.Vector3(-1, 0, 0).applyMatrix4(m).project(cam);
    const rr = new THREE.Vector3(1, 0, 0).applyMatrix4(m).project(cam);
    const top = new THREE.Vector3(0, 0.05, 0).applyMatrix4(m).project(cam);
    const bot = new THREE.Vector3(0, -0.05, 0).applyMatrix4(m).project(cam);
    const right = new THREE.Vector2(rr.x - l.x, rr.y - l.y), up = new THREE.Vector2(top.x - bot.x, top.y - bot.y);
    assert.ok(right.x > 0, what + ': text runs left to right');
    assert.ok(right.x * up.y - right.y * up.x > 0, what + ': not mirrored');
  };
  // each pose, settled
  for (let v = 0; v < 8; v++) {
    play(s, 5, { v0: v });
    check('variant ' + v + ' (' + JSON.stringify(poseFor(v).eye) + ')');
  }
  // the breakdown's poses
  for (let v = 0; v < 2; v++) { play(s, 6, { v0: v, bdFrom: 0 }); check('breakdown ' + v); }
  // all through a dive, while the totem is drawn
  play(s, 18, {
    v0: 2,
    each: function (sc) { if ((sc as unknown as { world: THREE.Group }).world.visible && !(sc as unknown as { tunnelShown: boolean }).tunnelShown) check('dive'); },
  });
  assert.equal(POSES.length, 4);
});

/** The countdown's chonky number (1..4) at column COUNT_X, or 0 when the sign shows none. */
function countdownDigit(px: SignPixels): number {
  for (let n = 1; n <= 4; n++) {
    let same = true;
    for (let i = 0; i < 8 && same; i++) {
      const bits = glyphColumn(FONT_CHONK, 48 + n, i);
      for (let r = 0; r < ROWS; r++) {
        const o = (r * COLS + COUNT_X + i) * 4;
        const lit = px.data[o] + px.data[o + 1] + px.data[o + 2] > 0.01;
        if (lit !== (((bits >> (7 - r)) & 1) === 1)) { same = false; break; }
      }
    }
    if (same) return n;
  }
  return 0;
}

test('Sign: the countdown counts the last bar down to the phrase\'s one (4, 3, 2, 1), then APHEX', function () {
  const s = new Sign();
  const seen: number[] = [];
  play(s, 7.4, {
    v0: 2,
    each: function (sc, beat) {
      if (beat < 12.1 || beat > 15.7 || beat % 1 > 0.5) return;
      // the chonky digit at column COUNT_X: which of 1..4 is it?
      const n = countdownDigit(sc.pixels);
      if (n > 0 && seen[seen.length - 1] !== n) seen.push(n);
    },
  });
  assert.deepEqual(seen, [4, 3, 2, 1]);
});

test('Sign: the dive lands on the music\'s phrase: with the clock pulled or pushed, nothing of the old phrase shows once the new one has', function () {
  for (const pull of [0.1, 0.3, 0.6, -0.3]) {
    const s = new Sign();
    const sc = s as unknown as { hue: number; diving: boolean; diveVariant: number; to: { eye: THREE.Vector3 } };
    let dv = -1, sawNew = false, arrive: THREE.Vector3 | null = null, landed = -1;
    const bad: string[] = [];
    play(s, 24, {
      v0: 2, pull,
      each: function (_s, beat) {
        if (sc.diving && dv < 0) { dv = sc.diveVariant; arrive = sc.to.eye.clone(); }
        if (dv < 0) return;
        if (Math.abs(sc.hue - signHue(dv + 1)) < 1e-9) sawNew = true;
        if (sawNew && Math.abs(sc.hue - signHue(dv)) < 1e-9 && signHue(dv) !== signHue(dv + 1)) bad.push('old colour at beat ' + beat.toFixed(3));
        if (!sc.diving && landed < 0) landed = beat;
        if (landed >= 0 && beat < landed + 3 && arrive && sc.to.eye.distanceTo(arrive) > 1e-6) bad.push('old pose at beat ' + beat.toFixed(3));
      },
    });
    assert.ok(dv >= 0 && sawNew && landed > 0, 'a dive ran to its end (pull ' + pull + ')');
    assert.deepEqual(bad.slice(0, 3), [], 'pull ' + pull + ' beats a second');
  }
});

test('Sign: the invaders march one way through their bar wherever a drop put the phrase\'s one (origin 1, 2, 3, 5)', function () {
  for (const origin of [49, 50, 51, 53]) {
    const s = new Sign();
    const sc = s as unknown as { figureOn: boolean };
    const bars = new Map<number, number[]>();
    play(s, 60, {
      v0: 0, bdFrom: 33, bdTo: origin,
      each: function (_s, beat) {
        if (beat < origin + 0.5 || !sc.figureOn) return;
        const rel = beat - origin, pbT = rel % 16, step = Math.floor(pbT) - 12;
        if (step < 0 || pbT % 1 < 0.3 || pbT % 1 > 0.45) return;        // mid-beat, before the shot
        let left = -1, lit = 0;
        for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (s.pixels.data[(r * COLS + c) * 4] + s.pixels.data[(r * COLS + c) * 4 + 1] + s.pixels.data[(r * COLS + c) * 4 + 2] > 0.01) { if (left < 0) left = c; lit++; }
        if (lit < 134 || countdownDigit(s.pixels) > 0) return;           // the invaders' rank (142 dots at least), not the countdown
        const k = Math.floor(rel / 16);
        const xs = bars.get(k) || [];
        if (xs[step] === undefined) xs[step] = left;
        bars.set(k, xs);
      },
    });
    assert.ok(bars.size >= 2, 'figure bars after the drop at ' + origin);
    bars.forEach(function (xs, k) {
      const d = xs.filter(function (x) { return x !== undefined; });
      const up = d.every(function (x, i) { return i === 0 || x >= d[i - 1]; }), down = d.every(function (x, i) { return i === 0 || x <= d[i - 1]; });
      assert.ok(up || down, 'origin ' + origin + ' phrase ' + k + ': ' + d.join(','));
    });
  }
});

test('Sign: with the clock pulled or pushed, the sign changes colour only where the music\'s phrase turns (or inside a dive)', function () {
  for (const pull of [0.3, 0.6, -0.3]) {
    const s = new Sign();
    const sc = s as unknown as { hue: number; diving: boolean; phraseNo: number };
    let hue = -1, ph = -1, was = false;
    const bad: string[] = [];
    play(s, 70, {
      v0: 1, pull,
      each: function (_s, beat) {
        if (hue >= 0 && sc.hue !== hue && !sc.diving && !was && sc.phraseNo === ph) bad.push('beat ' + beat.toFixed(3));
        hue = sc.hue; ph = sc.phraseNo; was = sc.diving;
      },
    });
    assert.deepEqual(bad.slice(0, 3), [], 'pull ' + pull);
  }
});

test('Sign: coming out of a dive into the typing way, the word is typed whole (not being deleted) all the way out', function () {
  const s = new Sign();
  const sc = s as unknown as { diving: boolean; diveB: number; diveVariant: number };
  // the word's dots as typing draws it whole, from its first column (the word and its cursor centred)
  const full = art('APHEX', FONT_STD).join('').split('').filter(function (ch) { return ch === '#'; }).length;
  const counts: number[] = [];
  play(s, 18, {
    v0: 14,
    each: function () {
      if (!sc.diving || sc.diveB < 12.1) return;
      assert.equal(wayFor(sc.diveVariant + 1, false), WAY.TYPE);
      let n = 0;
      const x0 = Math.floor((COLS - (5 * 6 + 5)) / 2);
      for (let c = x0; c < x0 + 29; c++) for (let r = 0; r < ROWS; r++) if (s.pixels.data[(r * COLS + c) * 4] + s.pixels.data[(r * COLS + c) * 4 + 1] + s.pixels.data[(r * COLS + c) * 4 + 2] > 0.01) n++;
      counts.push(n);
    },
  });
  assert.ok(counts.length > 60, 'frames of the landing: ' + counts.length);
  assert.ok(counts.every(function (n) { return n === full; }), 'dots of the word: ' + Math.min.apply(null, counts) + '..' + Math.max.apply(null, counts) + ' of ' + full);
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
  const sc = s as unknown as { furMat: THREE.ShaderMaterial; domeMat: THREE.ShaderMaterial; dustMat: THREE.ShaderMaterial; tunMat: THREE.ShaderMaterial; totem: THREE.Group };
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
  // fur: no strand grows out of a face of dots (a root inside a window, in front of the front face or behind the back)
  const g = (s.scene.getObjectByProperty('material', sc.furMat) as THREE.Mesh).geometry as THREE.InstancedBufferGeometry;
  const root = g.getAttribute('aRoot');
  let through = 0;
  for (let i = 0; i < root.count; i++) {
    const x = root.getX(i), y = root.getY(i), z = root.getZ(i);
    if (Math.abs(x) < G.WIN_X && Math.abs(y) < G.WIN_Y && (z > 0 || z < G.BAR_BACK)) through++;
  }
  // the invaders' rank on the panel, over every step of its bar, both ways (the leftmost and rightmost lit column)
  let left = COLS, right = -1, frames = 0;
  for (const v0 of [0, 1]) {
    play(s, 7.6, {
      v0,
      each: function (sc2, beat) {
        const pb = beat % 16;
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
    ['no fur grows out of a face', through === 0, through + ' roots'],
    ['the invaders seen', frames > 20, frames + ' frames'],
    ['the invaders\' rank clear of the panel\'s left edge', left >= 1, String(left)],
    ['the invaders\' rank clear of the panel\'s right edge', right <= COLS - 2, String(right)],
  ];
  const bad = rows.filter(function (r) { return !r[1]; }).map(function (r) { return r[0] + ' (' + r[2] + ')'; });
  assert.deepEqual(bad, [], rows.length + ' measures');
});
