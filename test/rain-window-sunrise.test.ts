// Rain Window, THE SECOND ROUND as it is seen (camera.ts: revealWay, wander; sunrise.ts), on made-up tracks:
//  - the cups and the pot, as the voice begins, and the photograph, as its picture line does, come into the picture at its lower edge,
//    the ones on the right, the other on the left; what we look at stays the window, and the notch in the hills where the sun will come;
//  - THE SUN RISES: all through the breakdown behind the hills, while the sky over them lightens; as the build begins its first rim breaches
//    the ridge, and dazzles; it climbs through all of the build, and the second drop has the whole of it. No ray of it is on the land before
//    the breach, and the photograph begins to catch the light a few beats sooner;
//  - AFTER THE SECOND DROP we lean on the sill: the photograph lies low in the left of the picture through the whole peak, and we look out, at the
//    sun, which stays clear between the window's post and the word;
//  - the camera walks as somebody does in that room: slowly, no way without a start and a settling, in a peak from place to place in a phrase or two.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Story } from '../src/visualizer/story';
import { BAR, POST, WIN, WORD_W, WORD_Y } from '../src/visualizer/scenes/rain-window/contract';
import { bloomAt, BREACH, breachAt, brightAt, BY_THE_DROP, DISC, freeAt, hourAt, morning, NOTCH, RIDGE, riseFor, skyAt, sunHigh } from '../src/visualizer/scenes/rain-window/sunrise';
import { gathers, PHOTO_AT, TEA_AT } from '../src/visualizer/scenes/rain-window/way';
import { at as tell, begins, dry, inside, length, ONE_ROUND, Part, Player, seen, show, standing, Thing, THREE_ROUNDS, v4 } from './rain-window-player';

const SCENE = dry();
const PRIVATE = SCENE as unknown as { reveal: number; inn: number; eye: { now: number[] }; told: Story };
const EARS = [false, true];
const by = function (ear: boolean): string { return ear ? ', by ear' : ', by the decks'; };
/** After the first drop, a peak, a breakdown and a build of so many beats, and the second drop. */
function second(calm: number, build: number, peak = 48): Part[] { return ([['intro', 16], ['groove', 32], ['breakdown', 32], ['build', 16], ['drop', 16], ['peak', peak], ['breakdown', calm], ['build', build], ['drop', 16], ['peak', 48], ['outro', 32]] as Part[]).filter(function (q) { return q[1] > 0; }); }
/** How far its upper edge stands over the ridge (under 0: below it), and its lower one. */
function top(y: number): number { return y + DISC - RIDGE; }
function foot(y: number): number { return y - DISC - RIDGE; }
/** A long second peak; and a second drop that no breakdown comes before. */
const PEAK_OF_128 = second(64, 32).map(function (q, i): Part { return i === 9 ? ['peak', 128] : q; }), NONE_BEFORE = second(0, 32);

let SILL: Thing[] = [];
const V = new THREE.Vector3();
/** Where the furthest places of some things are in the picture (-1 to 1 over it), and the middle of the box round them. */
function placed(things: Thing[]): { all: number[][]; box: number[]; mid: number[] } {
  const all: number[][] = [], box = [9, 9, -9, -9];
  for (const t of things) for (const p of t.hull) { V.copy(p).project(SCENE.camera); all.push([V.x, V.y]); box[0] = Math.min(box[0], V.x); box[1] = Math.min(box[1], V.y); box[2] = Math.max(box[2], V.x); box[3] = Math.max(box[3], V.y); }
  return { all, box, mid: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2] };
}
/** The middle pane of the window in the picture: how much of the picture it takes, and whether the picture's middle lies in it. */
function pane(): { share: number; middle: boolean } {
  const a = new THREE.Vector3(-POST, WIN[2], 0).project(SCENE.camera), b = new THREE.Vector3(POST, BAR, 0).project(SCENE.camera), c = function (x: number): number { return Math.max(-1, Math.min(1, x)); };
  return { share: (c(b.x) - c(a.x)) * (c(b.y) - c(a.y)) / 4, middle: a.x < 0 && b.x > 0 && a.y < 0 && b.y > 0 };
}
/** Where the notch in the far ridge is in the picture. */
function notch(): THREE.Vector3 { return new THREE.Vector3(NOTCH, RIDGE, -1).multiplyScalar(1000).add(SCENE.camera.position).project(SCENE.camera); }

test('Rain Window, the sunrise: as the voice begins the cups and the pot are just in the picture, low on the right, none of them in its middle; as the picture line comes the photograph is, low on the left; and what we look at is the window with the notch in the hills', async function () {
  SILL = await standing(SCENE);
  const wrong: string[] = [];
  for (const [calm, build, peak] of [[16, 16, 32], [32, 32, 48], [48, 16, 56], [64, 32, 64], [80, 64, 48], [128, 32, 80]]) for (const ear of EARS) for (const bpm of [124, 174]) for (const clock of [0, 19]) {
    const what = 'a breakdown of ' + calm + ' and a build of ' + build + by(ear) + ', ' + bpm + (clock ? ', later' : '') + ': ', say = function (ok: boolean, text: string): void { if (!ok) wrong.push(what + text); };
    const track = second(calm, build, peak), drop = begins(track, 'drop', 2), aim = new THREE.Vector3();
    let voice = -1, line = -1, tea = false, photo = false, deep = 0, lower = 0, least = 9, off = '', soon = 0;
    show(track, { ear, bpm, clock, scene: SCENE, from: begins(track, 'peak'), until: drop }, function (s, b) {
      const r = PRIVATE.reveal, xy = function (q: number[]): string { return q.map(function (x) { return x.toFixed(2); }).join(', '); };
      if (s.drops !== 1) return;
      // with the voice, not before it: they come in over the last beats before it, and a beat after it all of them are there
      const china = SILL.slice(1).map(function (t) { return seen(SCENE.camera, t); });
      if (r < 0.6 * TEA_AT) soon = Math.max(soon, ...china);
      if (voice < 0 && r >= TEA_AT) { voice = b; say((calm >= 48 ? Math.min : Math.max)(...china) > 0.5, 'as the voice begins they are coming in: ' + china.map(function (x) { return x.toFixed(2); }).join(' ')); }
      if (!tea && voice >= 0 && b >= voice + 1.1) {
        tea = true;
        const { all, box, mid } = placed(SILL.slice(1)), p = pane();
        say(Math.min(...china) > 0.98, 'a beat after it all of the cups and the pot: ' + china.map(function (x) { return x.toFixed(2); }).join(' '));
        say(mid[0] > 0.28 && mid[0] < 0.55 && mid[1] < -0.42 && box[0] > -0.12, 'their middle low on the right: ' + xy(mid) + ', from ' + box[0].toFixed(2));
        say(!all.some(function (q) { return Math.abs(q[0]) < 1 / 3 && Math.abs(q[1]) < 1 / 3; }), 'some of them in the picture\'s middle ninth');
        say(p.share > (ear ? 0.48 : 0.5) && p.middle, 'the middle pane is the larger part of the picture: ' + p.share.toFixed(2));
        // (by ear, out of the middle of a walk, a corner of its frame may come by: rain-window-story.test.ts)
        say(seen(SCENE.camera, SILL[0]) < (ear ? 0.06 : 0.03), 'the photograph is not in it: ' + seen(SCENE.camera, SILL[0]).toFixed(2));
      }
      SCENE.camera.getWorldDirection(aim);
      if (line < 0 && r >= PHOTO_AT) { line = b; deep = aim.y; }
      if (line >= 0) {
        // (by ear a build after a breakdown of 48 begins before that moment, and hurries to it: there the photograph lies whole some beats later)
        if (!photo && b >= line + (ear ? 3 : 0.3)) {
          photo = true;
          const { box, mid } = placed(SILL.slice(0, 1));
          say(seen(SCENE.camera, SILL[0]) > 0.98, 'at the picture line all of the photograph: ' + seen(SCENE.camera, SILL[0]).toFixed(2));
          say(mid[0] < -0.4 && box[2] < 0 && mid[1] < -0.5 && box[3] < -0.5, 'it lies low on the left: ' + xy(mid) + ', up to ' + box[2].toFixed(2) + ', ' + box[3].toFixed(2));
          if (!ear) say(inside(SCENE).look.find < (calm > 32 ? 0.01 : 0.2) && inside(SCENE).look.sun < 0.01, 'in the shade: the ray ' + inside(SCENE).look.find.toFixed(2) + ', the sun ' + inside(SCENE).look.sun.toFixed(2));
        }
        // nobody bends down to it: from there to the drop the eyes only come up again (the drift of the head is a two hundredth of a turn's way)
        lower = Math.max(lower, deep - aim.y);
      }
      // from well before its line to the drop: the window, and the place where the sun will come, in the picture's upper half
      if (r >= PHOTO_AT - 0.12) {
        const p = pane(), n = notch(); least = Math.min(least, p.share);
        if (!p.middle || !(n.x > 0 && n.x < 0.35 && n.y > 0.2 && n.y < 0.55)) off = off || s.chapter + ' beat ' + s.beatsIn.toFixed(1) + ', ' + (drop - b).toFixed(1) + ' before the drop: the notch at ' + xy([n.x, n.y]) + (p.middle ? '' : ', the window beside the middle');
      }
    });
    say(tea && photo, 'both moments come');
    say(soon === 0, 'long before the voice some of the cups or the pot: ' + soon.toFixed(2));
    say(lower < 0.002, 'the camera looks further down than at the photograph\'s moment, by ' + lower.toFixed(4));
    say(least > 0.3, 'of the picture the middle pane is ' + least.toFixed(2) + ' at the least');
    say(off === '', off);
  }
  assert.deepEqual(wrong.slice(0, 12), [], wrong.length + ' wrong');
});

test('Rain Window, the sunrise: the sun is under the hills through the breakdown while the sky lightens; it breaches the ridge as the build begins, as a spark; it climbs all through the build, and its bloom grows with it, by no burst; the drop has the whole of it; the photograph begins to catch the light a little before the breach', function () {
  assert.equal(BREACH, 0);
  assert.ok(top(sunHigh(1)) < 0 && top(sunHigh(1)) > -0.001, 'with 1 its upper edge is about to show: ' + top(sunHigh(1)).toFixed(4));
  const wrong: string[] = [];
  for (const [calm, build, peak] of [[16, 16, 32], [32, 16, 48], [64, 32, 64], [80, 64, 48], [128, 32, 80], [0, 32, 48]]) for (const ear of EARS) for (const bpm of [124, 150, 174]) {
    const what = 'a breakdown of ' + calm + ' and a build of ' + build + by(ear) + ', ' + bpm + ': ', say = function (ok: boolean, text: string): void { if (!ok) wrong.push(what + text); };
    const track = second(calm, build, peak), drop = begins(track, 'drop', 2), line = begins(track, 'build', 2);
    let last = -9, back = 0, told = -1, shows = -1, early = 0, dim = 0, wasSun = 0, bright = 0, darker = 0, light = -1, found = 0, spark = 0, soon = 0, falls = 0, burst = 0, wasBloom = 0, full = 0, out = -9, clear = -9, on = 9, slowest = 9, beatsUp = 0, yAt = 0;
    show(track, { ear, bpm, scene: SCENE, from: begins(track, 'peak'), until: length(track) }, function (_s, b) {
      const y = v4(SCENE, 'uSunAt').y, l = inside(SCENE).look, z = v4(SCENE, 'uMorn').z / (1 - 0.38 * l.stop);   // (as it is, not as the lens lets it in over the last beats)
      if (last > -9) back = Math.max(back, last - y);
      if (told < 0 && PRIVATE.reveal >= 1) told = b;
      if (shows < 0 && top(y) > 0.0008) shows = b;
      if (told < 0) { early = Math.max(early, l.sun); soon = Math.max(soon, l.glint); }
      if (light < 0 && l.find > 0.02) light = b;
      if (b < drop) {
        dim = Math.max(dim, wasSun - l.sun); wasSun = l.sun; darker = Math.max(darker, bright - z); bright = z; out = y;
        // (his word of 12-31: the white hot globe blooms gradually, slower than slow, through all of the build: on the breach it is no flash)
        if (told >= 0) { falls = Math.max(falls, wasBloom - l.glint); burst = Math.max(burst, l.glint - wasBloom); wasBloom = full = l.glint; }
        if (told >= 0 && b < told + build / 16) spark = Math.max(spark, l.glint);
        if (told >= 0 && b < told + 0.4 * build) found = Math.max(found, l.find);
        if (told >= 0 && b > told + 0.1 * build && b - beatsUp >= build / 8) { if (beatsUp > told) slowest = Math.min(slowest, (y - yAt) / (b - beatsUp) * build); beatsUp = b; yAt = y; }
      } else { if (b < drop + 1.5) clear = y; if (b < drop + 16) on = Math.min(on, l.sun); }
      last = y;
    });
    say(back < 1e-9, 'in one frame it sinks by ' + back.toFixed(5));
    if (!ear && calm) say(Math.abs(told - line) < 0.1, 'the story is at the breach at beat ' + (told - line).toFixed(2) + ' of the build');
    say(shows >= told && shows < told + Math.max(1.6, 0.05 * build), 'its rim shows ' + (shows - told).toFixed(2) + ' beats after that');
    say(early === 0 && soon === 0, 'sun on the land or in the lens before it: ' + early.toFixed(3) + ', ' + soon.toFixed(3));
    say(spark > 0.03 && spark < 0.2, 'its first rim is a spark: ' + spark.toFixed(2));
    say(falls < 1e-6 && burst < 1.2 / build, 'the bloom only grows, and in no frame by a burst: it falls by ' + falls.toFixed(4) + ', it jumps by ' + burst.toFixed(4));
    if (!ear) say(full > 0.9, 'and as the drop comes nearly all of it is there: ' + full.toFixed(2));
    say(dim < 1e-6 && darker < 1e-6, 'it only gets lighter: the sun falls by ' + dim.toFixed(4) + ', the sky by ' + darker.toFixed(4));
    if (calm >= 32 && !ear) say(light < told - 1 && light > told - 9, 'the photograph begins to catch the light ' + (told - light).toFixed(1) + ' beats before the breach');
    if (calm) say(found > 0.5, 'and lies in it before the build is half over: ' + found.toFixed(2));
    say(slowest > 0.012, 'it climbs on in every eighth of the build: ' + slowest.toFixed(4));
    say(foot(out) < 0 && foot(out) > -0.006, 'as the drop comes its lower edge is still at the ridge: ' + foot(out).toFixed(4));
    say(foot(clear) > 0.006, 'a beat and a half later it stands clear of it: ' + foot(clear).toFixed(4));
    say(on > 0.68, 'and the land lies in the sun: ' + on.toFixed(3));
    say(last > 0.25, 'by the track\'s end it is high: ' + last.toFixed(2));
  }
  assert.deepEqual(wrong.slice(0, 12), [], wrong.length + ' wrong');
});

test('Rain Window, the sunrise: the bloom is as even as an eye sees it: every eighth of the build adds the same share of what is there; and a cue into the middle of the build finds as much of the sun as whoever saw it rise', function () {
  const track = second(80, 64), line = begins(track, 'build', 2), rose: number[][] = [];
  show(track, { bpm: 150, scene: SCENE, from: line - 8, until: line + 64 }, function (_s, b) { if (b >= line) rose.push([b - line, inside(SCENE).look.glint, inside(SCENE).look.rise, inside(SCENE).look.find]); });
  const at = function (b: number): number[] { return rose.find(function (q) { return q[0] >= b; })!; };
  for (let k = 1; k < 7; k++) { const by_ = at(8 * k + 8)[1] / at(8 * k)[1]; assert.ok(by_ > 1.2 && by_ < 1.45, 'from beat ' + 8 * k + ' on, in eight beats, ' + by_.toFixed(2) + ' times as much'); }
  for (let k = 0; k <= 64; k++) assert.ok(freeAt(1 + BY_THE_DROP * k / 64) <= 1 && (k === 0 || bloomAt(1 + BY_THE_DROP * k / 64) > bloomAt(1 + BY_THE_DROP * (k - 1) / 64)));
  assert.ok(Math.abs(bloomAt(1 + BY_THE_DROP) - 1) < 1e-9 && Math.abs(bloomAt(2) - 1) < 1e-9, 'all of it with the drop, and no more after it');
  // (from the first peak, in the storm, onto a beat of the build: a second later all is where it would have been; the sun does not jump there, it climbs)
  for (const to of [12, 32, 52]) {
    const p = new Player(150, SCENE), S0 = begins(track, 'peak');
    const go = function (from: number, beats: number): void { const b0 = p.beat; while (p.beat - b0 < beats) p.step(tell(track, from + p.beat - b0)); };
    p.beat = S0 + 8; go(S0 + 8, 12); p.beat = line + to; go(line + to, 2.5);
    const l = inside(SCENE).look, want = at(to + 2.5);
    assert.ok(Math.abs(l.glint - want[1]) < 0.05 && Math.abs(l.rise - want[2]) < 0.004 && Math.abs(l.find - want[3]) < 0.1, 'a cue onto beat ' + to + ': the bloom ' + l.glint.toFixed(3) + ' of ' + want[1].toFixed(3) + ', the sun ' + l.rise.toFixed(3) + ' of ' + want[2].toFixed(3) + ', the photograph\'s light ' + l.find.toFixed(2) + ' of ' + want[3].toFixed(2));
  }
});

test('Rain Window, the sunrise: a hot cue back from the second drop or its peak into the build, or on from the build over the drop: the sun in the lens, its bloom, the sun and the photograph\'s light go where they belong in less than a second, in no frame at once, and none of them first goes out', function () {
  const track = second(80, 64), line = begins(track, 'build', 2), drop = begins(track, 'drop', 2), peak = begins(track, 'peak', 2), SHUT = SCENE as unknown as { lens: { uGlare: { value: THREE.Vector4 } }; glass: { uCentre: { value: THREE.Vector2 } } };
  /** What is watched, and how much of it may change in one frame (a sixtieth of a second): the lens's rest, its glare and its blinding, the disc's glow, the photograph's light. */
  const NAMES = ['the sun in the lens', 'the glare', 'the blinding', 'the disc', 'the photograph\'s light', 'the sun\'s height'], MOST = [0.10, 0.09, 0.25, 0.115, 0.07, 0.03];
  /** The sun is in the picture (a cue cuts to another view: where it has been high in the peak it comes down into that one from above). */
  const seen_ = function (): boolean { const c = SHUT.glass.uCentre.value; return Math.min(c.x, 1 - c.x, c.y, 1 - c.y) > 0.045; };
  const now = function (): number[] { const G = SHUT.lens.uGlare.value, l = inside(SCENE).look; return [G.z, G.y, G.x, v4(SCENE, 'uMorn2').z, l.find, l.rise]; };
  const wrong: string[] = [], worst = MOST.map(function () { return 0; });
  let cues = 0;
  const cue = function (from: number, to: number, bpm: number, wait: number): void {
    const p = new Player(bpm, SCENE), go = function (at: number, beats: number, each: () => void): void { const b0 = p.beat; while (p.beat - b0 < beats) { p.step(tell(track, at + p.beat - b0)); each(); } }, long = bpm / 60;
    p.beat = from - wait; go(from - wait, wait, function () { /* there */ });
    let was = now(), n = 0, saw = seen_(), out = !saw; const before = was, least = was.slice(), what = (from - line).toFixed(0) + ' to ' + (to - line).toFixed(0) + ' of the build, ' + bpm + ': ';
    p.beat = to;
    go(to, long, function () {
      const x = now(), sees = seen_(); n++; out = out || !sees;
      x.forEach(function (v, k) { const by_ = k || (saw && sees) ? Math.abs(v - was[k]) : 0; worst[k] = Math.max(worst[k], by_ / MOST[k]); least[k] = Math.min(least[k], v); if (by_ > MOST[k]) wrong.push(what + NAMES[k] + ' goes from ' + was[k].toFixed(3) + ' to ' + v.toFixed(3) + ' in frame ' + n); });
      was = x; saw = sees;
    });
    // (the beat's swell takes a quarter of it, from its top to its foot, and the bloom goes on growing)
    if (!out && least[0] < 0.68 * Math.min(before[0], was[0])) wrong.push(what + 'the sun goes out of the lens on the way: ' + before[0].toFixed(2) + ', ' + least[0].toFixed(2) + ', ' + was[0].toFixed(2));
    // (and a second later it is where it would have been without a cue)
    const there = was, q = new Player(bpm, SCENE), on = to + long; q.beat = on - 24; while (q.beat < on) q.step(tell(track, q.beat));
    const want = now();
    [0, 3, 4, 5].forEach(function (k) { if (Math.abs(there[k] - want[k]) > 0.12) wrong.push(what + NAMES[k] + ' is ' + there[k].toFixed(3) + ' a second later, and played there it is ' + want[k].toFixed(3)); });
    cues++;
  };
  // (the reader's own: playlist number 9's beat 528, twelve into the peak, back to 448, twelve into the build)
  cue(peak + 12, line + 12, 150, 40);
  for (const bpm of [124, 150, 174]) {
    for (const from of [drop + 0.4, drop + 1.5, drop + 6, drop + 14, peak + 3, peak + 30, peak + 44]) for (const to of [2, 12, 32, 52, 61]) cue(from, line + to + from % 1, bpm, 24);   // (on the beat, as the decks do it: the sun's swell is the beat's)
    for (const from of [2, 12, 32, 52, 61]) for (const to of [peak + 2, peak + 12, peak + 40]) cue(line + from, to, bpm, 24);
  }
  assert.deepEqual(wrong.slice(0, 40), [], wrong.length + ' wrong; the largest steps, as shares of what is allowed: ' + worst.map(function (x) { return x.toFixed(2); }).join(', '));
  assert.equal(cues, 1 + 3 * (35 + 15));
});

test('Rain Window, the sunrise: the breach is ONE number, in beats of playlist number 9: sixteen beats sooner it comes in the breakdown, sixteen later in the build; on every track the sun is up by the drop', function () {
  const story = function (chapter: 'breakdown' | 'build', b: number, len: number): Story { return Object.assign({}, show([['peak', 1]], { until: 0.01, scene: SCENE }, function () { /* one frame, for a story */ }) && PRIVATE.told, { chapter, drops: 1, beatsIn: b, beatsLeft: len - b, p: b / len, source: 'decks' as const, toDrop: 1 }); };
  for (const [beats, calm, build] of [[-16, 80, 64], [16, 80, 64], [0, 80, 64], [-16, 32, 16], [16, 32, 16], [-60, 16, 16], [60, 16, 16]]) {
    let at = NaN, was = 0, back = 0;
    for (let b = 0; b < calm + build; b += 0.25) {
      const r = b < calm ? b / calm : 1 + (b - calm) / build, x = riseFor(b < calm ? story('breakdown', b, calm) : story('build', b - calm, build), r, 0, breachAt(beats));
      if (Number.isNaN(at) && x >= 1) at = b - calm;
      back = Math.max(back, was - x); was = x;
    }
    const want = beats < 0 ? Math.max(-0.5, beats / 80) * calm : Math.min(0.8, beats / 64) * build;
    assert.ok(Math.abs(at - want) <= 0.3, beats + ' on ' + calm + ' and ' + build + ': it breaches at beat ' + at + ' of the build, wanted ' + want);
    assert.ok(back < 1e-9 && was > 1.12, beats + ': up to ' + was.toFixed(3));
  }
});

test('Rain Window, the morning\'s light: every number of the air\'s table is one, the blue hour is blue above and red below, and the light on the land only gets brighter and warmer until the sun is up', function () {
  const m = morning();
  assert.ok(m.sky.every(function (x) { return Number.isFinite(x) && x >= 0; }) && m.mean.every(function (x) { return x > 0 && Number.isFinite(x); }));
  for (const deg of [-8, -6, -5]) { const low = skyAt(5, 0.6, deg, [0, 0, 0]), high = skyAt(40, 20, deg, [0, 0, 0]); assert.ok(low[0] > 3 * low[2] && high[2] > 1.2 * high[0], deg + ' degrees: ' + low + ' under ' + high); }
  let was = 0;
  for (let r = 0; r <= 2; r += 0.02) {
    const b = brightAt(r), h = hourAt(r);
    assert.ok(b >= was - 1e-9, 'rise ' + r.toFixed(2) + ': darker'); was = b;
    for (const c of [h.zenith, h.haze, h.sun, h.land]) assert.ok(c.length === 3 && c.every(function (x) { return x >= 0 && x < 4; }), 'rise ' + r.toFixed(2) + ': ' + c);
    assert.ok(h.sun[0] > h.sun[1] && h.sun[1] > h.sun[2], 'rise ' + r.toFixed(2) + ': the sun is ' + h.sun);
  }
});

test('Rain Window, the sunrise: on a track with one drop it rises in that drop\'s peak, by itself, once the photograph has been found; by the decks and by ear', function () {
  for (const [name, track, ear] of [['by the decks', ONE_ROUND, false], ['by ear', [['intro', 16], ['groove', 48], ['breakdown', 32], ['build', 32], ['drop', 16], ['peak', 128], ['outro', 48]], true], ['straight out', [['intro', 16], ['groove', 48], ['breakdown', 32], ['build', 32], ['drop', 16], ['outro', 64]], false]] as Array<[string, Part[], boolean]>) for (const bpm of [124, 174]) {
    const what = name + ', ' + bpm + ': '; let photo = -1, over = -1, last = -9, back = 0, lit = 0;
    show(track, { ear, bpm, scene: SCENE, from: begins(track, 'drop'), until: length(track) }, function (_s, b) {
      const y = v4(SCENE, 'uSunAt').y;
      if (last > -9) back = Math.max(back, last - y);
      last = y;
      if (photo < 0 && PRIVATE.reveal >= PHOTO_AT) photo = b;
      if (photo < 0) assert.equal(inside(SCENE).look.sun, 0, what + 'sun on the land before the photograph\'s moment, at beat ' + b.toFixed(1));
      if (over < 0 && top(y) > 0) over = b;
      lit = inside(SCENE).look.sun;
    });
    assert.ok(back < 1e-9, what + 'in one frame it sinks by ' + back.toFixed(5));
    assert.ok(photo > 0 && over > photo + 4, what + 'over the ridge at beat ' + over.toFixed(1) + ', the photograph\'s moment at ' + photo.toFixed(1));
    assert.ok(last > 0.2 && lit > 0.7, what + 'at the end it is high, ' + last.toFixed(2) + ', and shines, ' + lit.toFixed(2));
  }
});

test('Rain Window, the sunrise: a hot cue onto the second drop finds the sun coming over the ridge; one back from its peak into the breakdown lets it sink again over beats, in no frame a jump', function () {
  for (const bpm of [124, 150, 174]) {
    const what = bpm + ': ', beat = 60 / bpm;
    // out of the storm, and out of the breakdown
    for (const [chapter, into] of [['peak', 20], ['breakdown', 20], ['build', 4]] as Array<[Part[0], number]>) {
      const p = show([['peak', 1]], { bpm, scene: SCENE, until: 0.01 }, function () { /* the first frame */ });
      p.play(chapter, 8, 1, { into, len: 64, dropAhead: 60 });
      assert.ok(foot(v4(SCENE, 'uSunAt').y) < 0);
      p.play('drop', 0.01, 2, { len: 16, dropAhead: null });
      const first = v4(SCENE, 'uSunAt').y;
      p.play('drop', 1.49, 2, { into: 0.01, len: 16, dropAhead: null });
      assert.ok(foot(first) < 0.004 && top(first) > 0.02 && foot(v4(SCENE, 'uSunAt').y) > 0.006 && inside(SCENE).look.sun > 0.7, what + 'from the ' + chapter + ': on the hit it leaves the ridge: ' + first.toFixed(3) + ', a beat and a half later ' + v4(SCENE, 'uSunAt').y.toFixed(3));
    }
    // back from the fair day
    const p = show([['peak', 1]], { bpm, scene: SCENE, until: 0.01 }, function () { /* the first frame */ });
    p.play('build', 16, 1, { len: 16, dropAhead: 16 }); p.play('drop', 16, 2, { len: 16, dropAhead: null }); p.play('peak', 24, 2, { len: 48, dropAhead: null });
    const high = v4(SCENE, 'uSunAt').y; let was = high, most = 0, up = 0;
    p.play('breakdown', 12, 1, { into: 8, len: 80, dropAhead: 136, each: function () { const y = v4(SCENE, 'uSunAt').y; most = Math.max(most, was - y); up = Math.max(up, y - was); was = y; } });
    assert.ok(high > 0.12 && was < -0.05, what + 'from ' + high.toFixed(2) + ' down behind the hills again: ' + was.toFixed(3));
    assert.ok(most < (high + 0.13) * 0.04 && 12 * beat > 4, what + 'in one frame it sinks by ' + most.toFixed(4) + ' of ' + (high - was).toFixed(2));
    assert.ok(up < 0.0005, what + 'and then it goes on rising as it does: ' + up.toFixed(5) + ' in a frame');
  }
});

test('Rain Window, the sunrise: once the sun has risen it never goes down again, whatever chapter comes after: by ear, by the decks, and where one takes over from the other', function () {
  // (by ear a peak of 14 bars raises it, and nobody knows whether another breakdown comes; by the decks only a track whose chapters were set by hand has a breakdown after its last drop)
  const ROUND: Part[] = [['intro', 16], ['groove', 32], ['breakdown', 32], ['build', 16], ['drop', 16]], NEXT: Part[] = [['breakdown', 48], ['build', 32], ['drop', 16], ['peak', 64], ['outro', 16]];
  const WAYS: Array<[string, Part[], boolean]> = [
    ['by ear, a long peak and the next breakdown', ROUND.concat([['peak', 128]], NEXT), true],
    ['by ear, a peak that had raised it half way', ROUND.concat([['peak', 112]], NEXT), true],
    ['by ear, a long peak and the next drop out of a build', ROUND.concat([['peak', 128]], NEXT.slice(1)), true],
    ['by ear, a long peak and the next drop out of nothing', ROUND.concat([['peak', 128]], NEXT.slice(2)), true],
    ['by ear, a dip in a long peak, and the groove goes on', ROUND.concat([['peak', 120], ['breakdown', 12], ['peak', 64], ['outro', 16]]), true],
    ['by ear, an outro that was none', ROUND.concat([['peak', 128], ['outro', 16]], NEXT), true],
    ['by ear, a dip in the second peak', ROUND.concat([['peak', 48]], NEXT.slice(0, 3), [['peak', 64], ['breakdown', 12], ['peak', 64], ['outro', 16]]), true],
    ['by the decks, one drop and a breakdown after its peak', ROUND.concat([['peak', 96], ['breakdown', 48], ['outro', 32]]), false],
    ['by the decks, one drop, a breakdown, and the groove once more', ROUND.concat([['peak', 96], ['breakdown', 48], ['groove', 48], ['outro', 32]]), false],
    ['by the decks, two drops and a breakdown after the last peak', ROUND.concat([['peak', 48]], NEXT.slice(0, 4), [['breakdown', 48], ['outro', 32]]), false],
  ];
  const wrong: string[] = [];
  const watch = function (what: string): { see: () => void; end: () => void } {
    let y = -9, rise = 0, most = 0, down = 0, high = 0, lost = 0, hidden = false;
    return {
      see: function () {
        const l = inside(SCENE).look, now = v4(SCENE, 'uSunAt').y;
        // (as the clouds gather for a third drop it gives back, behind them, the last bit, what it has climbed on the fair day: Look.climb)
        hidden = hidden || gathers(PRIVATE.told);
        if (y > -9 && !hidden) { most = Math.max(most, y - now); down += Math.max(0, y - now); }
        lost = Math.max(lost, rise - l.rise);
        y = now; rise = l.rise; high = Math.max(high, now);
      },
      end: function () {
        if (!(high > RIDGE)) wrong.push(what + ': it never rose: ' + high.toFixed(3));
        if (down > 1e-6 || lost > 1e-9) wrong.push(what + ': it sinks by ' + down.toFixed(3) + ' in all, in one frame by ' + most.toFixed(4) + ' (of riseFor\'s measure ' + lost.toFixed(3) + ')');
      },
    };
  };
  for (const [name, track, ear] of WAYS) for (const bpm of [124, 140, 174]) {
    const w = watch(name + ', ' + bpm);
    show(track, { ear, bpm, scene: SCENE, from: begins(track, 'drop') }, w.see); w.end();
  }
  const HANDS: Array<[string, (p: Player, each: () => void) => void]> = [
    ['the decks take over in a breakdown from an ear that was in a long peak', function (p, each) { p.play('peak', 144, 1, { mic: true, each }); p.play('breakdown', 40, 1, { into: 6, len: 64, dropAhead: 90, each }); p.play('build', 32, 1, { len: 32, dropAhead: 32, each }); p.play('drop', 16, 2, { len: 16, dropAhead: null, each }); p.play('peak', 32, 2, { len: 64, dropAhead: null, each }); }],
    ['the decks fall silent late in the second peak', function (p, each) { p.play('drop', 16, 2, { len: 16, dropAhead: null, each }); p.play('peak', 56, 2, { len: 64, dropAhead: null, each }); p.play('peak', 40, 2, { mic: true, into: 56, len: 128, each }); }],
    ['by ear, a lone hit that was taken for the second drop', function (p, each) { p.play('peak', 48, 1, { mic: true, len: 128, each }); p.play('breakdown', 32, 1, { mic: true, len: 64, each }); p.play('drop', 3, 2, { mic: true, len: 16, each }); p.play('breakdown', 24, 1, { mic: true, into: 35, len: 64, each }); p.play('build', 16, 1, { mic: true, len: 16, each }); p.play('drop', 16, 2, { mic: true, len: 16, each }); }],
  ];
  for (const bpm of [124, 174]) for (const [name, on] of HANDS) {
    const p = show([['peak', 1]], { bpm, scene: SCENE, until: 0.01 }, function () { /* the first frame */ }), w = watch(name + ', ' + bpm);
    on(p, w.see); w.end();
  }
  assert.deepEqual(wrong.slice(0, 40), [], wrong.length + ' wrong');
});

test('Rain Window, the sunrise: a story told anew by ear, in the scene that stays, begins with the sun down, in its own place', function () {
  const p = show([['peak', 1]], { bpm: 140, scene: SCENE, until: 0.01 }, function () { /* the first frame */ });
  p.play('peak', 128, 1, { mic: true, len: 128 }); p.play('outro', 24, 1, { mic: true, len: 16 });
  assert.ok(v4(SCENE, 'uSunAt').y > 0.2 && v4(SCENE, 'uSunAt').x < NOTCH - 0.1, 'it stood high, and had gone on along the sky');
  p.play('intro', 16, 0, { mic: true }); p.play('groove', 32, 0, { mic: true, len: 64 }); p.play('breakdown', 32, 0, { mic: true, len: 64 }); p.play('build', 16, 0, { mic: true }); p.play('drop', 16, 1, { mic: true }); p.play('peak', 40, 1, { mic: true, len: 128 });
  assert.ok(Math.abs(v4(SCENE, 'uSunAt').y - sunHigh(0)) < 1e-6 && Math.abs(v4(SCENE, 'uSunAt').x - NOTCH) < 1e-3, 'deep under the hills, below the notch: ' + v4(SCENE, 'uSunAt').x.toFixed(3) + ', ' + v4(SCENE, 'uSunAt').y.toFixed(3));
});

/** The walk, without the sway of the hand: every way from one rest to the next. */
interface Way { what: string; from: number; beats: number; far: number; top: number; at: number; whole: boolean; peak: boolean }
/** Under so many units a second we stand. */
const STILL = 0.1;
function walk(track: Part[], ear: boolean, bpm: number, until = length(track)): { ways: Way[]; tops: Map<string, [number, number]> } {
  const ways: Way[] = [], tops = new Map<string, [number, number]>();
  let was: number[] | null = null, on: Array<[number, number]> = [], what = '', whole = true, peak = false, ran = false;
  const end = function (settled: boolean): void {
    const far = on.reduce(function (n, q) { return n + q[1] / 60; }, 0), k = on.reduce(function (m, q, i) { return q[1] > on[m][1] ? i : m; }, 0);
    if (far > 0.3) ways.push({ what, from: on[0][0], beats: on[on.length - 1][0] - on[0][0], far, top: on[k][1], at: k / on.length, whole: whole && settled, peak });
    on = [];
  };
  show(track, { ear, bpm, scene: SCENE, until }, function (s, b) {
    const e = PRIVATE.eye.now, v = was ? Math.hypot(e[0] - was[0], e[1] - was[1], e[2] - was[2]) * 60 : 0, name = s.chapter + ' ' + s.drops;
    was = [e[0], e[1], e[2]];
    // (in the room, from the frame on in which we are there to the third drop's build; a drop's first two beats are its own)
    if (PRIVATE.inn < 1 || s.chapter === 'intro' || s.drops > 2 || (s.chapter === 'drop' && s.beatsIn < 2)) { ran = false; return; }
    if (!tops.has(name) || v > tops.get(name)![0]) tops.set(name, [v, s.beatsIn]);
    if (v < STILL) { if (on.length) end(true); ran = true; return; }
    if (!on.length) { what = name + ' beat ' + s.beatsIn.toFixed(1); whole = ran; peak = s.chapter === 'peak'; }
    if (s.drops === 1 && PRIVATE.reveal > 0) peak = false;   // (the reveal's own way, from here on)
    on.push([b, v]);
  });
  if (on.length) end(false);
  return { ways, tops };
}

test('Rain Window, the sill: after the second drop we come down to it, slowly, and the photograph is in the picture through the whole peak, low on the left, while we look out: at the lake and at the sun, clear between the post and the word', async function () {
  SILL = SILL.length ? SILL : await standing(SCENE);
  const sun = new THREE.Vector3(), wrong: string[] = [];
  let frames = 0;
  for (const [name, track] of [['48 beats of it', second(64, 32)], ['a long one', PEAK_OF_128], ['no breakdown before it', NONE_BEFORE]] as Array<[string, Part[]]>) for (const ear of EARS) for (const bpm of [124, 150, 174]) for (const clock of [0, 21]) {
    const drop = begins(track, 'drop', 2), end = begins(track, 'outro');
    let last: number[] | null = null;
    show(track, { ear, bpm, clock, fps: 30, scene: SCENE, from: drop - 24, until: end }, function (s, b) {
      if (b < drop) return;
      const on = b - drop, at = inside(SCENE).at, say = name + by(ear) + ', ' + bpm + ', beat ' + on.toFixed(1) + ' after the drop: ', photo = seen(SCENE.camera, SILL[0]), S = v4(SCENE, 'uSunAt');
      frames++;
      sun.set(S.x, S.y, -1).multiplyScalar(1000).add(SCENE.camera.position).project(SCENE.camera);
      const post = V.set(-POST, 1, 0).project(SCENE.camera).x, word = V.set(-WORD_W, WORD_Y, 0).project(SCENE.camera).x, over = V.set(0, WORD_Y + 0.25 * WORD_W, 0).project(SCENE.camera).y;
      // the sun: in the picture on every frame, never behind the wood, nor behind the word
      if (Math.abs(sun.x) > 0.9 || sun.y < 0 || sun.y > 0.95) wrong.push(say + 'the sun is out of the picture, at ' + sun.x.toFixed(2) + ', ' + sun.y.toFixed(2));
      if (sun.x < post + 0.08) wrong.push(say + 'the sun is behind the post: ' + sun.x.toFixed(2) + ', ' + post.toFixed(2));
      if (sun.y < over + 0.08 && sun.x > word - 0.04) wrong.push(say + 'the sun is behind the word: ' + sun.x.toFixed(2) + ', ' + word.toFixed(2));
      // the photograph: not before we are down there, and from then on all of it but a corner; low, on the left, never in the middle
      if (on < 16 && photo > 0) wrong.push(say + 'the photograph already: ' + photo.toFixed(2));
      if (on >= 32) {
        const q = placed([SILL[0]]);
        if (photo < 0.95) wrong.push(say + 'the photograph is cut: ' + photo.toFixed(2));
        if (q.mid[0] > -0.45 || q.mid[1] > -0.6 || q.box[2] > -0.15 || q.box[3] > -0.5) wrong.push(say + 'the photograph is not at the edge: its middle at ' + q.mid.map(function (x) { return x.toFixed(2); }).join(', '));
        if (at.y > -1.2 || at.y < WIN[2] + 2) wrong.push(say + 'we are not over the sill: ' + at.y.toFixed(2));
      }
      // and what we look at is out there: the picture's middle is the window's middle pane, which is the largest thing in it, and we look neither down nor up
      const look = -SCENE.camera.matrixWorld.elements[9], w = pane();
      if (!w.middle || w.share < 0.36 || Math.abs(look) > 0.09) wrong.push(say + 'we do not look out: ' + w.share.toFixed(2) + ', ' + look.toFixed(3));
      // (on the way down it never comes up again)
      if (last && on < 28 && at.y > last[1] + 0.012) wrong.push(say + 'up again');
      last = [at.x, at.y, at.z];
    });
  }
  assert.deepEqual(wrong.slice(0, 12), [], wrong.length + ' wrong of ' + frames);
  assert.ok(frames > 8000);
});

test('Rain Window, the walk: in the room nobody runs: no chapter faster than it is now and a tenth, every way starts and settles, and in a peak it takes 24 beats or more from one place to the next', function () {
  // a track of three rounds, long ones: how fast it goes at most, chapter by chapter (units a second, a unit is ten centimetres; at 150 beats a minute), measured as the new story stood, and a tenth
  // (from the second drop into its peak it is one way, down to the sill, no faster than the one to the photograph before it)
  const LONG: Part[] = [['intro', 32], ['groove', 64], ['breakdown', 164], ['build', 32], ['drop', 16], ['peak', 48], ['breakdown', 80], ['build', 64], ['drop', 16], ['peak', 48], ['breakdown', 16], ['build', 16], ['drop', 16], ['peak', 32]];
  const MOST: { [chapter: string]: number } = { 'breakdown 0': 0.92, 'build 0': 0.44, 'drop 1': 0.21, 'peak 1': 0.36, 'breakdown 1': 1.31, 'build 1': 0.65, 'drop 2': 1.19, 'peak 2': 1.08, 'breakdown 2': 1.11, 'build 2': 1.43 };
  const { tops } = walk(LONG, false, 150);
  Object.keys(MOST).forEach(function (k) { const t = tops.get(k); assert.ok(t && t[0] < 1.1 * MOST[k], k + ': ' + (t ? t[0].toFixed(2) + ' units a second at beat ' + t[1].toFixed(1) : 'not played') + ', and it was ' + MOST[k]); });
  const wrong: string[] = [];
  let whole = 0, legs = 0;
  // (long peaks; one drop, up to its outro. A track of 16-beat chapters has to hurry, and one by ear after a breakdown it has not foreseen: those are only asked how fast)
  const PEAKS: Part[] = [['intro', 32], ['groove', 128], ['breakdown', 64], ['build', 32], ['drop', 16], ['peak', 128], ['breakdown', 32], ['build', 32], ['drop', 16], ['peak', 128], ['outro', 64]];
  for (const [name, track, until, most] of [['long ones', LONG, length(LONG), 1.6], ['long peaks', PEAKS, length(PEAKS), 2.5], ['one drop', ONE_ROUND, begins(ONE_ROUND, 'outro'), 1.7]] as Array<[string, Part[], number, number]>) for (const bpm of [124, 150]) {
    const { ways, tops: all } = walk(track, false, bpm, until);
    all.forEach(function (t, k) { if (t[0] > most) wrong.push(name + ', ' + bpm + ', ' + k + ': ' + t[0].toFixed(2) + ' units a second at beat ' + t[1].toFixed(1)); });
    for (const w of ways) {
      const say = name + ', ' + bpm + ', from ' + w.what + ' on, ' + w.far.toFixed(1) + ' units in ' + w.beats.toFixed(1) + ' beats: ';
      if (w.whole) { whole++; if (w.at < 0.1 || w.at > 0.9) wrong.push(say + 'it is fastest ' + (100 * w.at).toFixed(0) + ' percent of the way through'); }
      if (w.peak && w.far > 1) { legs++; if (w.beats < 24) wrong.push(say + 'a run'); }
    }
  }
  assert.deepEqual(wrong.slice(0, 12), [], wrong.length + ' wrong');
  assert.ok(whole > 40 && legs >= 12, whole + ' ways from rest to rest, ' + legs + ' of them from place to place in a peak');
});

test('Rain Window, the sunrise: the glow is the second round\'s and its day\'s: there is none before the first drop\'s storm is over, none once the clouds have gathered for the third drop, and none up in the storm', function () {
  for (const ear of [false, true]) {
    let most = 0;
    show(THREE_ROUNDS, { ear, bpm: 150, fps: 30, scene: SCENE }, function (s, b) {
      const l = inside(SCENE).look, storm = s.drops < 1 || s.drops > 2 || (s.drops === 1 && (s.chapter === 'drop' || (s.chapter === 'breakdown' && s.beatsIn < 1))) || (s.drops === 2 && s.chapter === 'build' && s.p > 0.95);
      if (storm) assert.ok(l.dawn < 0.02, (ear ? 'by ear' : 'by the decks') + ', ' + s.chapter + ' ' + s.drops + ', beat ' + b.toFixed(1) + ': the sky glows: ' + l.dawn.toFixed(3)); else most = Math.max(most, l.dawn);
    });
    assert.ok(most > 0.8, 'and it is there: ' + most.toFixed(2));
  }
});
