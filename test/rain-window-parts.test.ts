// What Rain Window's parts promise, on made-up tracks: the sun in the lens at the second drop (lens.ts), the flight after the
// third (pieces.ts, way.ts, air.ts, sky.ts), the way of the reveal (camera.ts, rain-window.ts), the lightning, and that the first
// frame it draws reads nothing that was never drawn. The order of the story is in rain-window-story.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Chapter, CHAPTERS } from '../src/visualizer/story';
import { initEnv } from '../src/visualizer/scenes/kit';
import { afterglow, FINALE, fracture, Look, lookFor, RainWindow, Strike } from '../src/visualizer/scenes/rain-window';
import { Cells, CELLS, crawlsFor, litFor, pulseAt, pulses, shareOf, SHINE } from '../src/visualizer/scenes/rain-window/cells';
import { WIN, WORD_W, WORD_Y } from '../src/visualizer/scenes/rain-window/contract';
import { INDOORS } from '../src/visualizer/scenes/rain-window/indoors';
import { HELD } from '../src/visualizer/scenes/rain-window/flashes';
import { glareAt } from '../src/visualizer/scenes/rain-window/lens';
import { pieceGeometry } from '../src/visualizer/scenes/rain-window/pieces';
import { Ahead, cloudFor, PHOTO_AT, speedFor } from '../src/visualizer/scenes/rain-window/way';
import { strokeTexture } from '../src/visualizer/scenes/rain-window/writing';
import { at, begins, dry, DT, Gait, heard, inside, length, Part, Player, show, Showing, standing, Synth, THREE_ROUNDS, told, v4 } from './rain-window-player';
import { cloudHides } from './word-cover';

const SCENE = dry(), EARS = [false, true];
const PARTS = SCENE as unknown as {
  fast: number; reveal: number; struck: number; strike: Strike; cells: Cells; place: THREE.Vector3;
  glass: { uniforms: { uBurn: { value: number } } };
  lens: { uGlare: { value: THREE.Vector3 }; sun: THREE.Mesh; passes: THREE.Object3D[] };
  air: { uWhirl: { value: THREE.Vector3 } }; sky: { uBody: { value: THREE.Vector4 }; uHollow: { value: number } };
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
    const lit = PARTS.struck < 1.5;                      // (the storm lit the sky a moment before the cue: then it is held back, Flashes)
    p.play('drop', 0.01, 2, { len: 16 });
    assert.ok(lit ? Math.abs(G.x - HELD) < 0.02 : G.x > 0.95 && G.y > 0.95, 'from the ' + chapter + ' after drop ' + drops + ': ' + G.x.toFixed(2));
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
    const p = show([['groove', 1]], { scene: SCENE, until: 0.01 }, function () { /* the first frame */ });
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

test('Rain Window, the flight: we are in each cloud in our way, and out of it, on the beats the story says, and the word is out again by the eighth and by the next phrase', function () {
  let heaps = 0, banks = 0, was: Ahead | null = null, late = 0, where = '';
  const B = PARTS.sky.uBody.value;
  for (const [ear, peak] of [[false, 32], [false, 144], [true, 128]] as Array<[boolean, number]>) for (const bpm of [124, 174]) for (const early of [0, 8]) {
    const track = storm(peak), hit = begins(track, 'drop', 3);
    let near = NaN, far = NaN;                              // where its sides were on the frame before
    show(([['intro', 16 + early]] as Part[]).concat(track), { ear, bpm, scene: SCENE, from: 0 }, function (s, b) {
      if (s.chapter !== 'intro' && b < hit + 16 + early) return;
      const c = s.chapter === 'intro' ? null : cloudFor(s), what = s.chapter + ' ' + s.drops + ', beat ' + s.beatsIn.toFixed(2) + by(ear) + ', ' + bpm;
      // (that one stands there whole; its side passes us within so many beats of its moment)
      if (c && was && c.bank === was.bank && c.in < was.in) for (const [x, y, side] of [[c.in, B.x, near], [c.out, B.y, far]]) if (side > 0 && y <= 0) {
        if (side === near) { if (c.bank) banks++; else heaps++; }
        if (Math.abs(x) > late) { late = Math.abs(x); where = what; }
        assert.equal(B.z, 1, what + ': all of it is there: ' + B.z.toFixed(2));
      }
      if (c && c.in < -0.4 && c.out > 0.4) assert.ok(B.x < 0 && B.y > 0, what + ': we are in it: ' + B.x.toFixed(2) + ' to ' + B.y.toFixed(2));
      if (s.chapter === 'peak' && s.beatsIn > 31 && (s.beatsIn % 32 < 3 || Math.abs(s.beatsIn % 32 - 9) < 1)) assert.ok(cloudHides(PARTS.sky) < 0.12, what + ': the word is out: ' + cloudHides(PARTS.sky).toFixed(2));
      was = c; near = B.x; far = B.y;
    });
  }
  assert.ok(heaps >= 30 && banks >= 30, heaps + ' heaps and ' + banks + ' banks flown into');
  assert.ok(late < 0.4, late.toFixed(2) + ' beats off: ' + where);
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
    const most = ear ? 0.14 : 0.1;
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
  // and it falls the way the word is read, not as the sun would lay it, upside down (through(): both the word and the mist round it)
  assert.ok(/vec4 st = strokeAt\(vec2\(g\.x, 2\.0 \* WORD\.y - g\.y\)\);/.test(INDOORS), 'the word on the sill can be read from where we stand');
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
      for (const g of word) { const z = (2 * WORD_Y - g[1] - WIN[2]) / slant; near = Math.min(near, (g[0] - x * z) * n[0] + z * n[1]); }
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

// ---- The lightning
test('Rain Window, the lightning: what is left of a strike only falls, in steps', function () {
  for (const k of [3.2, 3.4, 4.2]) for (let own = 0; own <= 1; own += 0.05) {
    let was = afterglow(0, k, own), most = 0, least = 1;
    assert.equal(was, 1);
    for (let t = 0.002; t < 4; t += 0.002) {
      const now = afterglow(t, k, own);
      assert.ok(now <= was && now >= 0, 'it comes up again after ' + t.toFixed(3) + ' s: ' + now + ' after ' + was);
      if (now > 0.05) { const by = Math.log(was / now) / (0.002 * k); most = Math.max(most, by); least = Math.min(least, by); }   // (1: as fast as e)
      was = now;
    }
    assert.ok(was < 0.001 && most > 1.5 && least < 0.5, 'it holds, and falls: ' + least.toFixed(2) + ' to ' + most.toFixed(2));
  }
});

test('Rain Window, the lightning: the first drop sets the word alight, it burns through the storm, and half way to the photograph the weather has put it out', function () {
  const burn = function (): number { return PARTS.glass.uniforms.uBurn.value; };
  for (const [calm, build] of [[16, 16], [32, 16], [80, 32]]) for (const ear of EARS) for (const bpm of [124, 174]) {
    const track = second(calm, build), what = 'a breakdown of ' + calm + by(ear) + ', ' + bpm;
    let half = -1, photo = -1, stormy = 0;
    show(track, { ear, bpm, scene: SCENE, from: begins(track, 'build') + 2, until: begins(track, 'build', 2) + 0.8 * build }, function (s, b, p) {   // (in that build's last beats a cloud passes before the sun, and it burns again)
      const u = burn(), r = PARTS.reveal, when = what + ', ' + s.chapter + ' ' + s.drops + ' beat ' + s.beatsIn.toFixed(1) + ': ' + u.toFixed(3);
      if (s.drops === 0) { assert.equal(u, 0, when + ' before the drop'); return; }
      if (s.drops === 1 && r === 0) { stormy++; assert.ok(u >= 1, when); return; }
      if (r < PHOTO_AT / 2) return;
      assert.equal(lookFor(s, {} as Look, r).burn, 0, when + ': told still from half way on');
      if (half < 0) { half = p.time; if (calm >= 64) assert.ok(u < 0.06, when + ' at half way'); }
      if (r >= PHOTO_AT && photo < 0) { photo = b; assert.ok(u < 0.03, when + ' at the photograph\'s moment'); }
      if (p.time > half + 4.5) assert.equal(u, 0, when + ', long after half way');
    });
    assert.ok(stormy > 1000 && photo > 0);
  }
});

test('Rain Window, the lightning: the first drop and the third come in a strike of their own on the hit, whatever struck 0.3 seconds before: the storm, a build, an answer to the synth; so soon after one of the storm\'s the sky is not lit whole again', function () {
  const FROM: Array<[number, string, Chapter, number, boolean]> = [
    [1, 'the storm', 'intro', 0, false], [1, 'the storm', 'groove', 0, false], [1, 'a build', 'build', 0, false], [1, 'an answer to the synth', 'breakdown', 0, true],
    [3, 'the storm', 'peak', 1, false], [3, 'a build', 'build', 2, false], [3, 'an answer to the synth', 'breakdown', 0, true],
  ];
  for (const [n, name, chapter, drops, sung] of FROM) for (const ear of EARS) for (const bpm of [124, 174]) {
    const what = 'drop ' + n + ' after ' + name + ' in the ' + chapter + ' ' + drops + by(ear) + ', ' + bpm, beat = bpm / 3600, y = new Synth(sung ? [1, 4, 7, 10] : []);
    const p = show([[chapter, 1]], { scene: SCENE, bpm, until: 0.001 }, function () { /* the first frame */ }), frame = p.frame.bind(p);
    p.frame = function (s, dt) { y.step(DT); const f = frame(s, dt); Object.assign(f.audio, { mid: y.mid, high: y.high }); return f; };
    // on to a strike, and 0.3 seconds further
    let b = 4, hit = false;
    while (!hit && b < 64) { const was = PARTS.struck; p.step(told(chapter, b, 64, drops, { mic: ear, dropAhead: 64 - b })); b += beat; hit = PARTS.struck < was; }
    assert.ok(hit, what + ': no strike');
    for (let i = 1; i < 18; i++) { p.step(told(chapter, b, 64, drops, { mic: ear, dropAhead: 64 - b })); b += beat; }
    const before = PARTS.struck, own = PARTS.strike, light = v4(SCENE, 'uBolt').w;
    assert.ok(Math.abs(before - 0.3) < 0.02 && !own.big, what + ': it was ' + before.toFixed(2) + ' s ago');
    if (sung) assert.ok(own.rise! > 0.2, what + ': a soft one');
    // the hit
    let top = 0, at = -1, last = 0;
    for (let i = 0; i < 40; i++) {
      p.step(told('drop', i * beat, 16, n, { mic: ear, dropAhead: null }));
      const w = v4(SCENE, 'uBolt').w;
      if (i === 0) assert.ok(PARTS.strike.big && PARTS.struck < 0.02, what + ': it does not strike');
      if (w > top) { assert.ok(at === i - 1, what + ': a second flash in frame ' + i); top = w; at = i; } else assert.ok(w <= last + 1e-9, what + ': it comes up again in frame ' + i);
      last = w;
    }
    // (an answer to the synth is soft: the sky was not lit. By the decks this is a hot cue: rain-window-cues.test.ts)
    assert.ok(at < 5 && (sung ? top > 1 && top > light : top > 0.25 && top < 0.5), what + ': up in ' + (at + 1) + ' frames to ' + top.toFixed(2));
  }
});

/** The strikes and the cells of light of a track, on whatever frame each begins. */
interface Struck { b: number; t: number; aloft: number; bolt: boolean; chapter: Chapter; drops: number }
function struck(track: Part[], o: Showing): { strikes: Struck[]; far: Struck[]; } {
  const strikes: Struck[] = [], far: Struck[] = [];
  let since = 99, off = 0;
  show(track, Object.assign({ scene: SCENE }, o), function (s, b, p) {
    const one = { b, t: p.time, aloft: v4(SCENE, 'uAloft').x, bolt: PARTS.strike.bolt, chapter: s.chapter, drops: s.drops };
    if (PARTS.struck < since) strikes.push(one);
    for (let k = off; k < PARTS.cells.begun; k++) far.push(one);
    since = PARTS.struck; off = PARTS.cells.begun;
  });
  return { strikes, far };
}

test('Rain Window, the lightning: an intro of 16 beats has a bolt while we are up in the clouds and another once we are down, as one of 32 has', function () {
  for (const [len, ear] of [[16, false], [32, false], [16, true]] as Array<[number, boolean]>) for (const bpm of [124, 150, 174]) for (const from of [0, 64, 208]) {   // (whatever the music's count of beats is as it comes in)
    const bolts = struck([['outro', from], ['intro', len], ['groove', 16]], { ear, bpm, from, until: from + len }).strikes.filter(function (h) { return h.bolt; }), what = len + ' beats' + by(ear) + ', ' + bpm + ', from beat ' + from + ': ' + bolts.map(function (h) { return (h.b - from).toFixed(0) + ' (' + h.aloft.toFixed(3) + ')'; }).join(', ');
    assert.ok(bolts.some(function (h) { return h.aloft > 0.6; }), 'none up in the clouds: ' + what);
    // (down: at 0.03 we are a third of a metre over where we stand at the window, highAt)
    assert.ok(bolts.some(function (h) { return h.aloft < 0.03; }), 'none on the ground: ' + what);
  }
});

test('Rain Window, the lightning: in the storm after the first drop no cloud lights up by itself within half a second after a strike, and there are never more than two strikes in any sixteen beats', function () {
  let flickers = 0, all = 0;
  for (const early of [0, 16, 32, 80, 144]) for (const [ear, peak] of [[false, 96], [true, 48]] as Array<[boolean, number]>) for (const bpm of [120, 150, 174]) {
    const track: Part[] = [['intro', 16 + early], ['build', 32], ['drop', 16], ['peak', peak], ['breakdown', 32], ['build', 16], ['drop', 16]], drop = begins(track, 'drop'), what = bpm + by(ear) + ', the drop on beat ' + drop;
    const { strikes, far } = struck(track, { ear, bpm, from: drop - 8, until: drop + 16 + peak }), own = strikes.filter(function (h) { return h.drops === 1; });
    assert.ok(own[0].b - drop < 0.1, what + ': the drop\'s own is the first');
    own.forEach(function (h, i) { if (i > 1) assert.ok(h.b - own[i - 2].b > 15.5, what + ': three from beat ' + (own[i - 2].b - drop).toFixed(1) + ' to ' + (h.b - drop).toFixed(1)); });
    far.forEach(function (f) { strikes.forEach(function (h) { assert.ok(f.t < h.t || f.t - h.t > 0.5, what + ': a cell ' + (f.t - h.t).toFixed(2) + ' s after the strike of beat ' + (h.b - drop).toFixed(1)); }); });
    flickers += far.filter(function (h) { return h.drops === 1; }).length; all += own.length;
  }
  assert.ok(flickers > 200 && all > 150, flickers + ' cells, ' + all + ' strikes');
});

// ---- The cells of light between the strikes
/** The cells that burn now, as the shaders have them: where from us, how bright, how wide. */
interface Burns { x: number; y: number; z: number; light: number; wide: number }
const burning = function (): Burns[] {
  const u = PARTS.cells.uniforms;
  return u.uCell.value.slice(0, u.uLit.value).map(function (c, i) { return { x: c.x, y: c.y, z: c.z, light: c.w, wide: Math.sqrt(u.uCellOf.value[i].x) }; });
};
const shine = function (all: Burns[]): number { return all.reduce(function (s, c) { return s + c.light * shareOf(c.wide, Math.hypot(c.x, c.y, c.z)); }, 0); };

test('Rain Window, the cells: each burns in two or three uneven pulses over a third to three quarters of a second, comes up in four frames or more, never above 1, and is not dark between them', function () {
  let two = 0, three = 0;
  for (let n = 1; n < 400; n++) {
    const p = pulses(n), end = p[p.length - 2];
    assert.ok(end > 0.33 && end < 0.75, n + ': ' + end.toFixed(2) + ' s');
    let tops = 0, was = 0, up = false;
    for (let t = 0; t < 1; t += DT) {
      const l = pulseAt(p, t);
      assert.ok(l >= 0 && l <= 1 && l - was < 0.40, n + ': up by ' + (l - was).toFixed(2) + ' in a frame');
      if (t > 0.07 && t < end - 0.24) assert.ok(l > 0.2, n + ': dark after ' + t.toFixed(2) + ' s');
      if (l < was && up) tops++; if (l !== was) up = l > was; was = l;
    }
    assert.equal(was, 0);
    if (tops === 2) two++; else if (tops === 3) three++; else assert.fail(n + ': ' + tops + ' pulses');
  }
  assert.ok(two > 100 && three > 100, two + ' of two pulses, ' + three + ' of three');
});

test('Rain Window, the cells: in the flight the clouds light up more and more often to the end of its peak; never more than so many at once, never more light in all than so much, and never dark for two beats', function () {
  let first = 0, end = 0;
  for (const [ear, peak] of [[false, 80], [false, 64], [true, 96]] as Array<[boolean, number]>) for (const bpm of [124, 150, 174]) for (const from of [0, 8, 64]) {
    const track: Part[] = [['drop', 16], ['drop', 16], ['build', 16 + from], ['drop', 16], ['peak', peak], ['outro', 32]], start = begins(track, 'peak'), what = 'a peak of ' + peak + by(ear) + ', ' + bpm + ', from beat ' + start, many = new Array(Math.floor(peak / 16)).fill(0);
    let was = 0, last = start, gap = 0, bolts = 0, crawling = false;
    show(track, { ear, bpm, scene: SCENE, from: start - 8, until: start + peak }, function (s, b) {
      const all = burning(), c = PARTS.cells;
      assert.ok(all.length <= CELLS && shine(all) <= SHINE + 1e-6, what + ', beat ' + (b - start).toFixed(1) + ': ' + all.length + ' burn, ' + shine(all).toFixed(3));
      if (b >= start) {
        many[Math.min(many.length - 1, Math.floor((b - start) / 16))] += c.begun - was;
        if (all.length || PARTS.struck < 0.6) last = b; gap = Math.max(gap, b - last);
        if (c.crawling && !crawling) bolts++;
      }
      was = c.begun; crawling = c.crawling;
    });
    assert.ok(many.every(function (n) { return n >= 7 && n <= 34; }), what + ': in each sixteen beats ' + many.join(', '));
    first += many[0] + many[1]; end += many[many.length - 2] + many[many.length - 1];
    assert.ok(gap < 2, what + ': dark for ' + gap.toFixed(1) + ' beats');
    assert.ok(bolts >= peak / 32 && bolts <= peak / 8, what + ': ' + bolts + ' bolts from tower to tower');
  }
  assert.ok(end > 1.15 * first, 'more and more of them: in its first 32 beats ' + first + ', in its last ' + end + ', in all these peaks');
});

test('Rain Window, the cells: a cell stays where it is in the storm while we fly by it, and is before us as it begins; under the clouds they stand over the hills, softer', function () {
  let flown = 0, high = 0, low = 0;
  const track: Part[] = [['intro', 32], ['groove', 32]], where = new Map<object, THREE.Vector3>();
  const look = function (): void {
    for (const c of PARTS.cells.all) {
      const at = c.at.clone().add(PARTS.place), old = where.get(c);
      if (!old) { where.set(c, c.sky ? c.at.clone() : at); if (c.sky) { low++; assert.ok(c.light <= 0.85 && c.at.y > 0 && c.at.z < 0, 'over the hills'); } else high++; continue; }
      if (c.sky) assert.ok(old.distanceTo(c.at) < 1e-9); else { flown = Math.max(flown, PARTS.fast); assert.ok(old.distanceTo(at) < 1e-6 || old.distanceTo(at) > 190, 'it moved by ' + old.distanceTo(at).toFixed(3)); }   // (the place is counted within 200 units)
    }
  };
  show(track, { bpm: 150, scene: SCENE }, look);
  assert.ok(high >= 5 && low >= 8, high + ' in the clouds and ' + low + ' over the hills');
  show(storm(64), { bpm: 150, scene: SCENE }, look);
  assert.ok(flown > 600);
});

test('Rain Window, the cells: in the intro\'s clouds a bolt crawls near by and most beats have a glow; where the storm holds its breath, and in fair weather, there is none', function () {
  for (const [len, ear] of [[16, false], [32, false], [16, true]] as Array<[number, boolean]>) for (const bpm of [124, 150, 174]) for (const from of [0, 64, 208]) {
    const lit = new Set<number>(); let up = 0, near = 99;
    show([['outro', from], ['intro', len], ['groove', 16]], { ear, bpm, scene: SCENE, from, until: from + len }, function (s, b) {
      const c = PARTS.cells, beat = Math.floor(b - from);
      if (v4(SCENE, 'uAloft').x > 0.6) up = beat + 1;
      if (burning().length || PARTS.struck < 0.8) lit.add(beat);
      if (c.crawling && v4(SCENE, 'uAloft').x > 0.6) near = Math.min(near, c.bolt.length());
    });
    const what = 'an intro of ' + len + by(ear) + ', ' + bpm + ', from beat ' + from, beats = Array.from(lit).filter(function (n) { return n < up; }).length;
    assert.ok(near < 9, what + ': its bolt is ' + near.toFixed(1) + ' off');
    assert.ok(beats >= 0.7 * up, what + ': ' + beats + ' of ' + up + ' beats in the clouds');
  }
  for (const chapter of CHAPTERS) for (const drops of [0, 1, 2]) for (let b = 0; b < 64; b++) for (const off of [false, true]) {
    if (chapter === 'intro' || (drops === 0 && chapter === 'groove') || (drops === 1 && (chapter === 'drop' || chapter === 'peak'))) continue;
    assert.ok(litFor(told(chapter, b, 64, drops), b, off, false) === 0 && !crawlsFor(told(chapter, b, 64, drops), b), chapter + ' ' + drops + ', beat ' + b);
  }
  let fair = 0;
  show(THREE_ROUNDS, { bpm: 150, scene: SCENE, from: begins(THREE_ROUNDS, 'breakdown', 2), until: begins(THREE_ROUNDS, 'drop', 3) }, function () { fair += burning().length; });
  assert.equal(fair, 0);
});

test('Rain Window, the cells: a hot cue lights none, and what burns there dies out: from frame to frame no light jumps up', function () {
  const track: Part[] = storm(80), peak = begins(track, 'peak'), beat = 150 / 3600;
  let burnt = 0;
  for (let from = peak + 6; from < peak + 40; from += 1.37) for (const to of [peak + 60, peak + 2, begins(track, 'breakdown') + 8, begins(track, 'outro') + 9, begins(track, 'build') - 20]) {
    if (Math.abs(to - from) < 9) continue;               // (that is a loop: there the storm goes on)
    let cued = false, b = from - 4, since = 0, count = 0;
    const p = new Player(150, SCENE), was = new Map<object, number>();
    p.beat = b;
    while (since < 0.3) {
      if (!cued && b >= from) { p.beat += to - b; b = to; cued = true; count = PARTS.cells.begun; burnt += burning().length; }
      p.step(at(track, b));
      const now = new Map<object, number>();
      for (const c of PARTS.cells.all) { const l = c.light * pulseAt(c.pulse, c.age); now.set(c, l); assert.ok(l - (was.get(c) || 0) < 0.40, 'from beat ' + (from - peak).toFixed(1) + ' to ' + (to - peak).toFixed(1) + ': up by ' + (l - (was.get(c) || 0)).toFixed(2)); }
      if (cued) { assert.equal(PARTS.cells.begun, count, 'one begins ' + since.toFixed(2) + ' s after the cue from beat ' + (from - peak).toFixed(1) + ' to ' + (to - peak).toFixed(1)); since += DT; }
      was.clear(); now.forEach(function (l, c) { was.set(c, l); });
      b += beat;
    }
  }
  assert.ok(burnt > 60, burnt + ' burnt as the cue came');
});

// ---- The first frame it draws (the stand-in for the page's renderer stays from here on: no test after this one)
/** What a shader asks for only when something is so: the uniform, that condition in the shader's own words, and the same from its uniforms. */
const ASKED: Array<[string, RegExp, (u: { [name: string]: { value: unknown } }) => boolean]> = [
  ['uClouds', /uAloft\.x > 0\.0 \? cloudAt\(q\)|if \(uAloft\.x >= 0\.46\)/, function (u) { return (u.uAloft.value as THREE.Vector4).x > 0; }],
  ['uCloudsFar', /uAloft\.x > 0\.0 \? cloudAt\(q\)/, function (u) { return (u.uAloft.value as THREE.Vector4).x > 0; }],
  ['uRings', /rain = uAir\.x[^]*if \(rain > 0\.01\)/, function (u) { return (u.uAir.value as THREE.Vector4).x > 0.01; }],
  ['uSoft', /if \(uGlass\.y > 0\.01\) clear_ = mix\(clear_, texture2D\(uSoft/, function (u) { return (u.uGlass.value as THREE.Vector4).y > 0.01; }],
  ['uLampsSoft', /uGlass\.y > 0\.01 && uLamps > 0\.01 \? texture2D\(uLampsSoft/, function (u) { return (u.uGlass.value as THREE.Vector4).y > 0.01 && (u.uLamps.value as number) > 0.01; }],
  // (once the window has broken it is asked for in vain: in a pane that is gone the open view is taken)
  ['uBroken_', /if \(uAloft\.z > 0\.0\) at \+= texture2D\(uBroken_[^]*mix\(1\.0 - paneAt\(g\), 1\.0, uAloft\.w\)/, function (u) { const a = u.uAloft.value as THREE.Vector4; return a.z > 0 && a.w > 0; }],
];
/** What remembers itself from frame to frame: it is read before it is drawn, and begins empty. */
const REMEMBERS = ['uFilm', 'uFoam'];

test('Rain Window: on the first frame it draws, whatever chapter it comes in, nothing is read that has not been drawn', function () {
  const drawn = new Set<THREE.Texture>(), none = function (): void { /* no GPU here */ }, missing = new Set<string>(), asked = new Set<string>();
  let to: THREE.WebGLRenderTarget | null = null, what = '', reads = 0;
  const marks = function (): void { if (to) to.textures.concat(to.depthTexture || []).forEach(function (t) { drawn.add(t); }); };
  const look = function (o: THREE.Object3D): void {
    o.traverseVisible(function (q) {
      const m = (q as THREE.Mesh).material;
      if (!(m instanceof THREE.ShaderMaterial)) return;
      const code = (m.vertexShader + m.fragmentShader).replace(/\/\/.*|\/\*[^]*?\*\//g, '');
      for (const name of Object.keys(m.uniforms)) {
        const t = m.uniforms[name].value as THREE.Texture | null;
        if (!t || !(t.isRenderTargetTexture || (t as THREE.DepthTexture).isDepthTexture) || REMEMBERS.includes(name)) continue;
        if ((code.match(new RegExp('\\b' + name + '\\b', 'g')) || []).length < 2) continue;      // (it is only declared)
        reads++;
        if (drawn.has(t)) continue;
        const only = ASKED.find(function (a) { return a[0] === name && a[1].test(code); });
        if (only && !only[2](m.uniforms)) asked.add(name); else missing.add(name + ' in the ' + what);
      }
    });
  };
  const renderer = {
    domElement: { addEventListener: none }, autoClear: true, getRenderTarget: function () { return null; }, setRenderTarget: function (t: THREE.WebGLRenderTarget | null) { to = t; }, setClearColor: none, clear: marks,
    render: function (o: THREE.Object3D) { look(o); marks(); },
  };
  try { initEnv(renderer as unknown as THREE.WebGLRenderer); } catch { /* (it is the page's renderer from its first line on; what it lights a room with needs a GPU) */ }
  for (const chapter of CHAPTERS) for (const drops of chapter === 'intro' ? [0] : [0, 1, 2, 3]) for (const into of chapter === 'intro' || (chapter === 'drop' && drops === FINALE) || (chapter === 'build' && drops === 2) ? [0, 9] : [0]) {
    const s = new RainWindow(), p = new Player(140, s);
    (s as unknown as { whole_: boolean }).whole_ = true;                                          // (every file is in)
    drawn.clear();
    what = chapter + ' ' + drops + ', beat ' + into;
    p.step(told(chapter, into, 16, drops, { dropAhead: drops < FINALE ? 40 : null }));
    assert.ok(drawn.has((s as unknown as { view: THREE.WebGLRenderTarget }).view.texture), what + ': the picture is drawn');
    look(s.scene);                                                                                // (and then the page draws it)
  }
  assert.deepEqual([...missing], []);
  assert.ok(reads > 2000, reads + ' reads of what is drawn');
  assert.deepEqual([...asked].sort(), ASKED.map(function (a) { return a[0]; }).sort(), 'the list holds nothing that is drawn anyway');
});
