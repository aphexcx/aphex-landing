// What Rain Window's parts promise, on made-up tracks: the sun in the lens at the second drop (lens.ts), the flight after the
// third (pieces.ts, way.ts, air.ts, sky.ts), and the way of the reveal (camera.ts, rain-window.ts). The order of the story is
// in rain-window-story.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FINALE, fracture } from '../src/visualizer/scenes/rain-window';
import { WIN, WORD_W, WORD_Y } from '../src/visualizer/scenes/rain-window/contract';
import { INDOORS } from '../src/visualizer/scenes/rain-window/indoors';
import { glareAt } from '../src/visualizer/scenes/rain-window/lens';
import { pieceGeometry } from '../src/visualizer/scenes/rain-window/pieces';
import { PHOTO_AT, speedFor } from '../src/visualizer/scenes/rain-window/way';
import { strokeTexture } from '../src/visualizer/scenes/rain-window/writing';
import { at, begins, dry, Gait, heard, inside, length, Part, show, standing, THREE_ROUNDS, v4 } from './rain-window-player';

const SCENE = dry(), EARS = [false, true];
const PARTS = SCENE as unknown as {
  fast: number; reveal: number;
  lens: { uGlare: { value: THREE.Vector3 }; sun: THREE.Mesh; passes: THREE.Object3D[] };
  air: { uWhirl: { value: THREE.Vector3 } }; sky: { uWall: { value: THREE.Vector4 } };
};
const by = function (ear: boolean): string { return ear ? ', by ear' : ', by the decks'; };

/** After the first drop, a breakdown and a build of so many beats, and the second drop. */
function second(calm: number, build: number, peak = 48): Part[] { return [['intro', 16], ['groove', 16], ['breakdown', 16], ['build', 16], ['drop', 16], ['peak', peak], ['breakdown', calm], ['build', build], ['drop', 16], ['peak', 32]]; }
/** All of the storm: the third drop, its peak of so many beats, a quiet eye, a fourth drop, and the end. */
function storm(peak: number): Part[] { return [['drop', 16], ['drop', 16], ['build', 16], ['drop', 16], ['peak', peak], ['breakdown', 32], ['build', 32], ['drop', 16], ['peak', 32], ['outro', 32]]; }

// ---- The lens
test('Rain Window, the lens: the glare only falls: it no longer blinds after half a beat, and is over after eight', function () {
  let was = glareAt(0);
  assert.deepEqual(was, [1, 1], 'all of it on the hit');
  for (let b = 0.01; b < 20; b += 0.01) {
    const now = glareAt(b);
    now.forEach(function (x, i) { assert.ok(x <= was[i] && x >= 0, 'beat ' + b.toFixed(2) + ': ' + now + ' after ' + was); });
    if (b >= 0.5) assert.ok(now[0] < 0.1, 'blind at beat ' + b.toFixed(2) + ': ' + now[0].toFixed(3));
    if (b >= 8) assert.ok(now[0] < 1e-9 && now[1] === 0, 'over at beat ' + b.toFixed(2) + ': ' + now);
    was = now;
  }
  assert.ok(glareAt(2)[1] > 0.2, 'and the eye takes its time: ' + glareAt(2)[1].toFixed(2));
});

test('Rain Window, the lens: out of its build the second drop\'s flash is up within three to five frames and never rises again; whoever jumps onto that drop has all of it on the first frame', function () {
  const G = PARTS.lens.uGlare.value, blind: string[] = [];
  for (const ear of EARS) for (const bpm of [124, 150, 174]) for (const shift of [0, 0.4]) {   // (a drop's first frame may lie a little after its beat)
    const track = second(32, 16), drop = begins(track, 'drop', 2), what = bpm + by(ear) + (shift ? ', a little late' : '');
    let frames = 0, top = 0, tops = [0, 0], last = [0, 0], up = [true, true];
    show(track, { ear, bpm, scene: SCENE, from: drop - 6 + shift * bpm / 3600, until: drop + 40 }, function (_s, b) {
      const now = [G.x, G.y];
      if (b < drop) { assert.deepEqual(now, [0, 0], what + ': none before it'); return; }
      frames++;
      now.forEach(function (x, i) {
        if (up[i] && x >= last[i]) { tops[i] = frames; return; }
        up[i] = false;
        assert.ok(x <= last[i], what + ': it rises again at beat ' + (b - drop).toFixed(2) + ': ' + x + ' after ' + last[i]);
      });
      top = Math.max(top, now[0]); last = now;
      if (frames < 60) assert.ok(PARTS.lens.sun.visible, what + ': the layer is there');
    });
    assert.ok(tops.every(function (n) { return n >= 3 && n <= 5; }) && top > 0.5, what + ': up in ' + tops + ' frames, to ' + top.toFixed(2));
    // straight onto it, as the scene's first frame, and out of another place of the track
    show(track, { ear, bpm, scene: SCENE, from: drop + shift, until: drop + shift + 0.01 }, function (s) { assert.deepEqual([G.x, G.y], glareAt(s.beatsIn), what + ': a cue straight onto it'); blind.push(G.x.toFixed(2)); });
  }
  for (const [chapter, drops] of [['peak', 1], ['groove', 0], ['peak', 3], ['breakdown', 1]] as Array<[Part[0], number]>) {
    const p = show([['groove', 1]], { scene: SCENE, until: 0.1 }, function () { /* the first frame */ });
    p.play(chapter, 4, drops, { into: 20, len: 64, dropAhead: drops < 3 ? 60 : null });
    p.play('drop', 0.01, 2, { len: 16 });
    assert.ok(G.x > 0.95 && G.y > 0.95, 'from the ' + chapter + ' after drop ' + drops + ': ' + G.x.toFixed(2));
  }
  assert.ok(blind.length >= 12);
});

test('Rain Window, the lens: no glare at the first drop and the third, the layer is hidden in both storms, and the warm-up knows its pass', function () {
  const G = PARTS.lens.uGlare.value, layer = PARTS.lens.sun;
  let storms = 0, sunny = 0;
  for (const ear of EARS) show(THREE_ROUNDS, { ear, bpm: 150, scene: SCENE, from: begins(THREE_ROUNDS, 'drop') - 20 }, function (s) {
    if (s.drops === 1 && (s.chapter === 'drop' || (s.chapter === 'peak' && s.beatsIn < 56)) || s.drops >= FINALE) {
      storms++;
      assert.ok(G.x === 0 && G.y === 0 && !layer.visible, s.chapter + ' ' + s.drops + ', beat ' + s.beatsIn.toFixed(1) + by(ear) + ': glare ' + G.x.toFixed(3) + ', ' + G.y.toFixed(3) + (layer.visible ? ', the layer is drawn' : ''));
    } else if (layer.visible) sunny++;
  });
  assert.ok(storms > 8000 && sunny > 2000, storms + ' frames of storm, ' + sunny + ' with the sun in the lens');
  // cued out of the glare itself into another drop
  for (const drops of [1, FINALE]) {
    const p = show([['drop', 1]], { scene: SCENE, until: 0.01 }, function () { /* the first frame */ });
    p.play('drop', 1, 2, { len: 16 });
    assert.ok(G.y > 0.3, 'in the glare: ' + G.y.toFixed(2));
    p.play('drop', 0.01, drops, { len: 16 });
    assert.ok(G.x === 0 && G.y === 0 && !layer.visible, 'cued out of it onto drop ' + drops + ': ' + G.x + ', ' + G.y);
  }
  assert.equal(PARTS.lens.passes.length, 1);
  assert.ok(SCENE.passScenes().includes(PARTS.lens.passes[0]), 'passScenes() has the lens\'s pass');
});

// ---- The flight
test('Rain Window, the flight: every piece of the window flies away from us, or stays in the wood', function () {
  const go = pieceGeometry(fracture()).flying.getAttribute('aGo');
  let near = -Infinity, still = 0, slow = 0;
  for (let i = 0; i < go.count; i++) {
    const v = [go.getX(i), go.getY(i), go.getZ(i)];
    near = Math.max(near, v[2]);
    if (v.every(function (x) { return x === 0; })) still++; else if (v[2] > -0.4) slow++;
  }
  assert.ok(near <= 0, 'one comes at us: ' + near.toFixed(2));
  assert.equal(slow, 0, 'what flies goes off at once');
  assert.ok(still > 0 && still < 0.3 * go.count, 'the wood holds a few: ' + still + ' of ' + go.count);
});

test('Rain Window, the flight: faster and faster from the third drop\'s hit to the end of its peak, up to 700 metres a second, and what the wind carries comes at us in every frame up there', function () {
  for (const [ear, lengths] of [[false, [48, 72, 144]], [true, [128]]] as Array<[boolean, number[]]>) for (const peak of lengths) for (const bpm of [124, 150, 174]) {   // (by ear a peak lasts 128 beats)
    const track = storm(peak), hit = begins(track, 'drop', 3), end = hit + 16 + peak, what = 'a peak of ' + peak + by(ear) + ', ' + bpm;
    // as it is told
    let told = 0;
    for (let b = hit; b < end; b += 0.05) { const v = speedFor(ear ? heard(track, b) : at(track, b), bpm / 60); assert.ok(v >= told - 1e-9, what + ': told slower at beat ' + (b - hit).toFixed(2) + ': ' + v.toFixed(1) + ' after ' + told.toFixed(1)); told = v; }
    // as it is flown
    let was = 0, streams = -1, frames = 0, first = -1;
    show(track, { ear, bpm, scene: SCENE, from: hit - 8 }, function (s, b) {
      if (b < hit) return;
      const v = PARTS.fast, y = PARTS.air.uWhirl.value.y;
      if (first < 0) first = v;
      if (b < end) { assert.ok(v >= was - 1e-9, what + ': slower at beat ' + (b - hit).toFixed(2) + ': ' + v.toFixed(2) + ' after ' + was.toFixed(2)); was = v; }
      assert.ok(y > streams, what + ', ' + s.chapter + ' ' + s.drops + ' beat ' + s.beatsIn.toFixed(2) + ': the wind stands still: ' + y + ' after ' + streams); streams = y;
      frames++;
    });
    assert.ok(first < 5, what + ': it begins from rest: ' + first.toFixed(1));
    assert.ok(was >= 700, what + ': at its end ' + was.toFixed(0) + ' m a second');
    assert.ok(frames > 4000);
  }
});

test('Rain Window, the flight: walls of cloud stand in our way only where we fly fast, and none hides the word for more than half a second', function () {
  let slow = 0, walls = 0, whites = 0, longest = 0, where = '';
  const W = PARTS.sky.uWall.value;
  for (const [ear, peak] of [[false, 32], [false, 144], [true, 128]] as Array<[boolean, number]>) for (const bpm of [124, 174]) for (const early of [0, 8]) {
    const track = storm(peak), hit = begins(track, 'drop', 3);
    let white = 0;
    show(([['intro', 16 + early]] as Part[]).concat(track), { ear, bpm, scene: SCENE, from: 0 }, function (s, b) {
      if (s.chapter !== 'intro' && b < hit + 16 + early) return;
      if (PARTS.fast < 180) { slow++; assert.equal(W.y, 0, s.chapter + ' ' + s.drops + ', beat ' + s.beatsIn.toFixed(1) + by(ear) + ': a wall at ' + PARTS.fast.toFixed(0) + ' m a second'); }
      if (W.y > 0.99) walls++;
      // (how much of a white-out the wall is: from here on less than a third of the word's light is left)
      if (W.z > 0.7) { if (white === 0) whites++; white += 1 / 60; if (white > longest) { longest = white; where = s.chapter + ' ' + s.drops + ', beat ' + s.beatsIn.toFixed(1) + by(ear) + ', ' + bpm; } } else white = 0;
    });
  }
  assert.ok(slow > 10000 && walls > 10000 && whites > 40, slow + ' slow frames, ' + walls + ' with walls, ' + whites + ' walls flown through');
  assert.ok(longest <= 0.5, 'the word is hidden for ' + longest.toFixed(2) + ' s: ' + where);
});

// ---- The reveal
test('Rain Window, the reveal: its breakdown and its build are one smooth way: no frame changes how fast the camera goes, or how fast it turns, by more than a tenth of the most', function () {
  const jerks: string[] = [];
  let frames = 0;
  for (const [calm, build] of [[16, 16], [24, 16], [32, 32], [48, 16], [64, 32], [80, 64]]) for (const ear of EARS) for (const bpm of [124, 174]) for (const peak of [32, 48, 64, 80]) {   // (each peak ends at another of its four places)
    if (ear && peak > 48) continue;                    // (by ear the reveal begins in it)
    const track = second(calm, build, peak), begin = begins(track, 'breakdown', 2), eye = new Gait(), aim = new Gait(), look = new THREE.Vector3();
    show(track, { ear, bpm, scene: SCENE, from: begin - 8, until: begins(track, 'drop', 2) }, function (s, b) {
      if (b < begin - 1) return;
      const when = s.chapter + ' ' + s.beatsIn.toFixed(2);
      eye.see(inside(SCENE).at.toArray(), 1 / 60, when); aim.see(SCENE.camera.getWorldDirection(look).toArray(), 1 / 60, when);
      frames++;
    });
    const what = calm + ' and ' + build + ' beats after a peak of ' + peak + by(ear) + ', ' + bpm + ': ';
    // (by ear the build can begin a beat before the photograph's moment: then it has to hurry, by a hair more)
    const most = ear ? 0.12 : 0.1;
    if (eye.jerk > most) jerks.push(what + 'its speed by ' + (100 * eye.jerk).toFixed(0) + ' percent (' + eye.when + ')');
    if (aim.jerk > most) jerks.push(what + 'its turning by ' + (100 * aim.jerk).toFixed(0) + ' percent (' + aim.when + ')');
  }
  assert.ok(frames > 50000, String(frames));
  assert.deepEqual(jerks, []);
});

test('Rain Window, the reveal: the sun comes through the clouds in patches, and stands free only from the photograph\'s moment on; the word\'s light on the sill leaves bare wood before the frame', async function () {
  const suns = new Set<number>();
  for (const [name, track] of [['a breakdown of 16', second(16, 16)], ['of 40', second(40, 16)], ['of 80', second(80, 64)]] as Array<[string, Part[]]>) for (const ear of EARS) {
    let most = 0, after = 0, frames = 0;
    show(track, { ear, bpm: 140, scene: SCENE, from: begins(track, 'peak'), until: begins(track, 'drop', 2) + 32 }, function (s) {
      const l = inside(SCENE).look, S = v4(SCENE, 'uSunAt');
      if (S.z > 0.02) suns.add(Math.round(S.x * 500) / 500);
      if (s.drops !== 1) return;
      if (PARTS.reveal < PHOTO_AT) { most = Math.max(most, l.ray, S.w); if (PARTS.reveal > 0) frames++; } else after = Math.max(after, l.ray);
    });
    assert.ok(most < 0.5 && frames > 200, name + by(ear) + ': the sun stands free before the photograph\'s moment: ' + most.toFixed(2));
    assert.ok(after > 0.6, name + by(ear) + ': and after it, it does: ' + after.toFixed(2));
  }
  // where the light of a place of the glass falls on the sill (indoors.ts, cameBy: the same way round)
  const slant = Number(/#define SLANT ([\d.]+)/.exec(INDOORS)![1]);
  assert.ok(/vec2 cameBy\(vec3 p\) \{ return p\.xy \+ vec2\(uSunAt\.x, SLANT\) \* max\(p\.z, 0\.0\); \}/.test(INDOORS), 'the light still comes this way');
  const t = strokeTexture().image as unknown as { data: Uint16Array; width: number; height: number }, half = THREE.DataUtils.fromHalfFloat, word: number[][] = [], layers = t.height / 256;
  for (let i = 0; i < t.height; i += 2) for (let j = 0; j < t.width; j += 2) if (half(t.data[(i * t.width + j) * 4]) < 0) word.push([((j + 0.5) / t.width - 0.5) * 1280 / 600 * WORD_W, WORD_Y + (((i % 256) + 0.5) / 256 - 0.5) * 320 / 600 * WORD_W]);
  assert.ok(layers >= 1 && word.length > 5000 && Math.min.apply(null, word.map(function (g) { return g[0]; })) < -0.95 * WORD_W, 'the word: ' + word.length + ' places');
  const frame = (await standing(SCENE))[0].hull;
  let least = 99, sun = 0;
  assert.ok(suns.size > 10, 'so many places of the sun: ' + suns.size);
  suns.forEach(function (x) {
    // the frame's outline seen from above, against the light: the least distance along each of many directions, the largest of those
    let apart = -99;
    for (let a = 0; a < 180; a++) {
      const n = [Math.cos(a * Math.PI / 90), Math.sin(a * Math.PI / 90)];
      let far = -99, near = 99;
      for (const p of frame) far = Math.max(far, p.x * n[0] + p.z * n[1]);
      for (const g of word) { const z = (g[1] - WIN[2]) / slant; near = Math.min(near, (g[0] - x * z) * n[0] + z * n[1]); }
      apart = Math.max(apart, near - far);
    }
    if (apart < least) { least = apart; sun = x; }
  });
  assert.ok(least >= 0.4 && least < 3, 'between the word\'s light and the frame: ' + least.toFixed(2) + ' (the sun at ' + sun.toFixed(3) + ')');
});

test('Rain Window, the reveal: in a breakdown of 80 beats it is brighter every eight beats, up to beat 56', function () {
  for (const bpm of [124, 174]) {
    const track = second(80, 32), begin = begins(track, 'breakdown', 2), days: number[] = [];
    show(track, { bpm, scene: SCENE, from: begin - 24, until: begin + 57 }, function (_s, b) { if (b >= begin + 8 * days.length) days.push(inside(SCENE).look.day); });
    assert.equal(days.length, 8);
    for (let i = 1; i < 8; i++) assert.ok(days[i] - days[i - 1] >= 0.05, bpm + ': from beat ' + (8 * i - 8) + ' to ' + 8 * i + ' by ' + (days[i] - days[i - 1]).toFixed(3) + ': ' + days.map(function (d) { return d.toFixed(2); }).join(' '));
  }
});

test('Rain Window, the parts: the made-up tracks have what these tests look for', function () {
  assert.equal(begins(storm(32), 'peak'), 64); assert.equal(at(storm(32), 64).drops, FINALE); assert.equal(length(storm(32)), 240);
  assert.equal(at(second(16, 16), 130).drops, 1);
});
