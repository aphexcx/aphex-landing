// The logo as part of its scene (Dancing Cubes, Sign, Logo Tunnel): from time to time the scene's own things cover it, or it
// goes away, and it comes back. Nothing of that pops: not in a track that simply plays, not at a change of chapter, not
// after a hot cue onto a chapter's first beat, out of the middle of each of these moments. On the page's own deck clock
// (cdj.ts), one table for all three.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AT_REST, Frame, Scene } from '../src/visualizer/scene';
import { DancingCubes, NE, STRIDE } from '../src/visualizer/scenes/dancing-cubes';
import { LogoTunnel } from '../src/visualizer/scenes/logo-tunnel';
import { GEOM, letDown, Sign } from '../src/visualizer/scenes/sign';
import { Chapter, Story, STORY_AT_REST } from '../src/visualizer/story';
import { buildMap } from '../src/visualizer/story/map';
import { BEAT, Cdj, ms, named, Rig } from './cdj';

const colors = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.3, 0.5, 0.7), c: new THREE.Color(0.1, 0.1, 0.3) };

/** What of the logo a frame shows: its middle in the picture (-1..1 both ways), its width there, and how much of it is hidden (0..1). */
interface Seen { x: number; y: number; wide: number; hidden: number; /** The lamps that go out with it (Logo Tunnel). */ lamps?: number }

/** The share of the logo's box that nearer cubes hide, on a raster of 60 x 15 (one that the logo is just passing through, by how far it is through). */
export function behindCubes(s: DancingCubes): Seen {
  const v = s.camera.matrixWorldInverse.elements, A = s.cubes, c = new THREE.Vector3().copy(s.u.uLogoPos.value).applyMatrix4(s.camera.matrixWorldInverse);
  const hw = s.pose.lw / 2 / -c.z, hh = hw / 5, left = c.x / -c.z - hw, low = c.y / -c.z - hh, g = new Float32Array(900), tan = Math.tan(s.camera.fov * Math.PI / 360);
  for (let i = 0; i < NE; i++) {
    const o = i * STRIDE, X = A[o], Y = A[o + 1], Z = A[o + 2], h = A[o + 3], z = -(v[2] * X + v[6] * Y + v[10] * Z + v[14]);
    const over = Math.min(1, (-c.z - z) / (2.4 * h) + 0.5);
    if (h < 0.004 || z < 0.05 || !(over > 0)) continue;
    const x = (v[0] * X + v[4] * Y + v[8] * Z + v[12]) / z - left, y = (v[1] * X + v[5] * Y + v[9] * Z + v[13]) / z - low, r = h * 1.15 / z;
    const x1 = Math.min(59, Math.floor((x + r) / hw * 30)), y1 = Math.min(14, Math.floor((y + r) / hh * 7.5));
    for (let b = Math.max(0, Math.floor((y - r) / hh * 7.5)); b <= y1; b++) for (let a = Math.max(0, Math.floor((x - r) / hw * 30)); a <= x1; a++) g[b * 60 + a] = Math.max(g[b * 60 + a], over);
  }
  return { x: c.x / -c.z / tan / s.camera.aspect, y: c.y / -c.z / tan, wide: hw / tan / s.camera.aspect, hidden: g.reduce(function (n, x) { return n + x; }, 0) / 900 };
}

type Guts = { totem: THREE.Group; ground: THREE.Mesh; tunnelShown: boolean; u: Record<string, { value: number & THREE.Vector4 }> };
/** The sign's panel in points: hidden is one that is down among the people (below their heads), behind the field, or behind the ball. */
function onPole(s: Sign): Seen {
  const g = s as unknown as Guts, F = g.u.uFld.value, T = g.u.uToss.value, cam = s.camera, eye = cam.position, p = new THREE.Vector3(), q = new THREE.Vector3(), ball = new THREE.Vector3(F.x + T.x / F.w, F.y + T.y / F.w, F.z + T.z / F.w), R = T.w / F.w;
  let hidden = 0, n = 0;
  if (g.tunnelShown) return { x: 9, y: 9, wide: 0, hidden: 1 };
  for (let i = -7; i <= 7; i++) for (let j = -1; j <= 1; j++) {
    p.set(GEOM.WIN_X * i / 7, 0.06 * j, 0).applyMatrix4(g.totem.matrixWorld); n++;
    const d = q.copy(p).sub(eye), far = d.length(), u = ball.clone().sub(eye).dot(d) / far;
    const over = R > 0 && u > 0 && u < far ? Math.min(1, Math.max(0, (R - ball.clone().sub(eye).addScaledVector(d, -u / far).length()) / 0.03 + 0.5)) : 0;
    const high = (p.y - F.y) * F.w, low = F.w > 2 ? 0 : 1.65;
    hidden += Math.max(over, Math.min(1, Math.max(0, (low - high) / (F.w > 2 ? 0.4 : 0.1) + 0.5)));
  }
  const c = new THREE.Vector3().setFromMatrixPosition(g.totem.matrixWorld).project(cam), a = new THREE.Vector3(-GEOM.WIN_X, 0, 0).applyMatrix4(g.totem.matrixWorld).project(cam), z = new THREE.Vector3(GEOM.WIN_X, 0, 0).applyMatrix4(g.totem.matrixWorld).project(cam);
  return { x: c.x, y: c.y, wide: Math.abs(z.x - a.x) / 2, hidden: hidden / n };
}

type Tunnel = { u: Record<string, { value: number & THREE.Vector4 & THREE.Matrix3 }>; deep: { whales: Array<{ mesh: { visible: boolean }; pose: THREE.Matrix4; glow: THREE.Vector4 }> } };
/** The logo of the tunnel in points: hidden is one behind the wall of the bend, in the dark water, or behind the whale that crosses. */
function inTunnel(s: LogoTunnel): Seen {
  const g = s as unknown as Tunnel, u = g.u, C = u.uLogoPos.value, cam = u.uCamPos.value, bend = u.uBend.value, R = u.uCamRot.value.elements, tan = u.uTanHalf.value as number;
  const w = g.deep.whales[g.deep.whales.length - 1], body = w.pose.elements, size = Math.hypot(body[8], body[9], body[10]), W = u.uWalls.value;
  let hidden = 0, n = 0;
  for (let i = -3; i <= 3; i++) for (let j = -1; j <= 1; j++) {
    const X = C.x + (u.uLogoSize.value as number) * i / 3, Y = C.y + (u.uLogoSize.value as number) * 0.18 * j;
    let out = 0, over = 0;
    // (the shaft is seen from inside: a sight line meets its wall where it first leaves it, if a wall stands there)
    for (let k = 1, left = false; k < 48; k++) {
      const q = k / 48, z = C.z * q, r = Math.hypot(cam.x + (X - cam.x) * q - bend.x * z * z, cam.y + (Y - cam.y) * q - bend.y * z * z);
      if (r > 3 && !left) { left = true; if (!(z > W.x && z < W.y)) break; }
      out = Math.max(out, r);
    }
    if (out <= 3 && !(C.z > W.x && C.z < W.y)) out = 0;
    if (w.mesh.visible) { const q = body[14] / C.z, dx = cam.x + (X - cam.x) * q - body[12], dy = cam.y + (Y - cam.y) * q - body[13], along = (dx * body[8] + dy * body[9]) / size / size, off = Math.hypot(dx, dy) ** 2 - (along * size) ** 2; over = Math.min(1, w.glow.x) * Math.min(1, Math.max(0, (0.42 - Math.abs(along)) / 0.06)) * Math.min(1, Math.max(0, (0.1 - Math.sqrt(Math.max(0, off)) / size) / 0.03)); }
    hidden += Math.max(Math.min(1, Math.max(0, (out - 3) / 0.3 + 0.5)), over, u.uMurk.value as number); n++;
  }
  const d = [C.x - cam.x, C.y - cam.y, C.z], x = d[0] * R[0] + d[1] * R[1] + d[2] * R[2], y = d[0] * R[3] + d[1] * R[4] + d[2] * R[5], z = d[0] * R[6] + d[1] * R[7] + d[2] * R[8];
  return { x: x / z / tan * 9 / 16, y: y / z / tan, wide: (u.uLogoSize.value as number) / z / tan * 9 / 16, hidden: hidden / n, lamps: u.uLamps.value.x };
}

// a made-up track whose chapters are long enough for all of these moments
const TRACK = named('A');
const PARTS = [['intro', 1], ['groove', 5], ['breakdown', 21], ['build', 37], ['drop', 45], ['outro', 67]].map(function ([chapter, bar]) { return { chapter: chapter as Chapter, bar: bar as number }; });
const CHAPTERS = buildMap(TRACK, [{ id: TRACK.id, starts: PARTS }]).chapters;
const start = function (c: Chapter): number { return CHAPTERS.filter(function (x) { return x.chapter === c; })[0].fromBeat; };

interface Show {
  name: string; make: () => Scene; seen: (s: Scene) => Seen;
  /** The moments: the chapter, a beat of it at which the logo is away (`least`: that much of it hidden, or it is out of the picture). */
  away: Array<[Chapter, number, number]>;
  /** At most so much of the hidden share, and so many points of a picture 1920 wide, in one frame. */
  cover: number; far: number;
}
const SHOWS: Show[] = [
  { name: 'Dancing Cubes', make: function () { return new DancingCubes(); }, seen: function (s) { return behindCubes(s as DancingCubes); },
    away: [['groove', 44, 0.6], ['breakdown', 29, 0.6], ['peak', 56, 0.9], ['outro', 55, 0.9]], cover: 0.36, far: 60 }, // (a near cube that grows on the kick covers up to 0.33 of it in a frame of plain play)
  { name: 'Sign', make: function () { return new Sign(); }, seen: function (s) { return onPole(s as Sign); },
    away: [['groove', 22, 0.5], ['breakdown', 36, 0.8], ['outro', 68, 0.8]], cover: 0.4, far: 60 }, // (left early it is lifted in a second, past their heads in a few frames)
  { name: 'Logo Tunnel', make: function () { return new LogoTunnel(); }, seen: function (s) { return inTunnel(s as LogoTunnel); },
    away: [['groove', 47, 0.9], ['breakdown', 38, 0.9], ['peak', 48, 0.6]], cover: 0.3, far: 60 },
];
/** A show on a deck that plays that track from beat `from` on; `each` sees every frame. */
function onDeck(show: Show, from: number, each: (now: Seen, s: Scene, rig: Rig) => void, parts = PARTS): { rig: Rig; deck: Cdj } {
  const rig = new Rig(), deck = new Cdj(1), dice = Math.random;
  Math.random = function () { return 0; };
  let s: Scene;
  try { s = show.make(); s.resize(1920, 1080); s.enter(); } finally { Math.random = dice; }
  rig.page.setLocal({}, [{ id: TRACK.id, starts: parts }]);
  rig.send({ t: 'track', deck: 1, analysis: TRACK });
  deck.ms = ms(from); deck.playing = deck.onAir = true;
  rig.cdjs.push(deck);
  rig.each = function () {
    const f = rig.a;
    s.update(Object.assign({ audio: f, t: rig.t, beats: f.beatPos, travel: f.beatPos, dt: f.dt, colors, variant: 0, story: rig.director.cur.clock.story }, AT_REST) as Frame);
    each(show.seen(s), s, rig);
  };
  return { rig, deck };
}
test('Sign: it is let down once in a long breakdown and a long outro, gone for eight beats, and up again as a phrase begins; never in a short one', function () {
  for (const chapter of ['breakdown', 'outro'] as Chapter[]) for (const length of [16, 32, 48, 64, 80, 125, 168, 288]) {
    let first = -1, last = -1, full = 0;
    for (let b = 0; b <= length; b += 0.25) { const x = letDown(chapter, b, length); if (x > 0) { if (first < 0) first = b; last = b; } if (x === 1) full += 0.25; }
    if (length < 56) { assert.equal(first, -1, chapter + ' of ' + length); continue; }
    assert.ok(full >= 8 && last - first <= 22 && (last + 0.25) % 16 === 0 && last < length - 7, chapter + ' of ' + length + ': from ' + first + ' to ' + last + ', gone for ' + full);
  }
  for (const chapter of ['intro', 'groove', 'build', 'drop', 'peak'] as Chapter[]) assert.equal(letDown(chapter, 40, 128), 0);
});
const inPicture = function (x: Seen): boolean { return Math.abs(x.x) - x.wide < 1 && Math.abs(x.y) - x.wide * 0.4 < 1; };
/** What of a step from one frame to the next is a pop ('' : nothing); a frame of 1/60 s, or `frames` of them. */
function pop(show: Show, was: Seen, now: Seen, frames = 1): string {
  const cover = now.wide > 1.2 ? 0 : Math.abs(now.hidden - was.hidden), far = Math.hypot((now.x - was.x) * 960, (now.y - was.y) * 540, (now.wide - was.wide) * 960) / Math.max(1, now.wide); // (wider than the picture: by its own measure, a zoom)
  const shown = Math.min(now.hidden, was.hidden) < 0.95 && (inPicture(now) || inPicture(was)), lamps = Math.abs((now.lamps || 0) - (was.lamps || 0)); // (what is wholly hidden, or outside, may be anywhere)
  if (!now.wide || !was.wide) return ''; // (Sign's own dive into a lamp, and out of it)
  const bad = (shown && (cover > show.cover * frames || far > show.far * frames)) || lamps > 0.08 * frames;
  return bad ? 'the logo goes ' + far.toFixed(0) + ' points, ' + (100 * cover).toFixed(0) + '% of it is covered or bared' + (lamps > 0.08 * frames ? ', the lamps step by ' + lamps.toFixed(2) : '') + ' in one frame' : '';
}
const isBack = function (x: Seen): boolean { return inPicture(x) && Math.abs(x.x) < 0.8 && Math.abs(x.y) < 0.95 && x.hidden < 0.35 && x.wide > 0.05 && x.wide < 1.2; };
/** After a cue out of a moment the logo is back within so many beats (a short intro builds it, or lifts the sign, in that time). */
const BACK_IN = 16;
for (const show of SHOWS) for (const [chapter, beat, least] of show.away) test(show.name + ', on the decks: the logo is away at beat ' + beat + ' of the ' + chapter + ', a cue from there onto any chapter\'s first beat pops nothing, and the logo comes back', function () {
  const bad: string[] = [];
  for (const to of ['intro', 'groove', 'breakdown', 'build', 'peak', 'outro'] as Chapter[]) {
    let was: Seen | null = null, cued = false, most = 0, back = NaN;
    // (a show that comes on in a groove tells 16 beats of intro first)
    const { rig, deck } = onDeck(show, start(chapter) + beat - (chapter === 'groove' ? 28 : 8), function (now, _s, r) {
      const st = r.director.cur.clock.story;
      if (was && cued) {
        const what = pop(show, was, now);
        if (what && bad.length < 12) bad.push('onto the ' + to + ': ' + what);
        if (back !== back && st.chapter === to && st.beatsIn < beat - 1 && st.beatsIn > 0.5 && isBack(now)) back = st.beatsIn; // (a frame after the cue, in the new place)
      } else if (!cued) most = Math.max(most, inPicture(now) ? now.hidden : 1);
      was = now;
    });
    while (deck.ms < ms(start(chapter) + beat)) rig.step();
    assert.ok(most >= least, 'the logo is away there: ' + (100 * most).toFixed(0) + '% of it');
    cued = true;
    deck.ms = ms(start(to));
    rig.run(7 * BEAT / 1000);
    while (back !== back && deck.ms < ms(start(to) + BACK_IN)) rig.step();
    if (!(back <= BACK_IN)) bad.push('onto the ' + to + ': the logo is not back in ' + BACK_IN + ' beats');
  }
  assert.deepEqual(bad, []);
});
for (const show of SHOWS) for (const [chapter, beat] of show.away) test(show.name + ', on the decks: a cue from beat ' + beat + ' of the ' + chapter + ' onto the drop is a cut, as every drop is: the logo stands whole within two beats, and stays', function () {
  let cued = false, late = 0, seen = 0;
  const { rig, deck } = onDeck(show, start(chapter) + beat - (chapter === 'groove' ? 28 : 8), function (now, _s, r) {
    const st = r.director.cur.clock.story;
    if (!cued || st.chapter !== 'drop' || st.beatsIn < 2 || st.beatsIn > 10) return;
    seen++; if (!(inPicture(now) && now.hidden < 0.35 && now.wide > 0.4)) late++;
  });
  while (deck.ms < ms(start(chapter) + beat)) rig.step();
  cued = true; deck.ms = ms(start('drop')); rig.run(10 * BEAT / 1000);
  assert.ok(seen > 100, 'looked at ' + seen + ' frames of the drop');
  assert.equal(late, 0, 'the logo is not whole in ' + late + ' of ' + seen + ' frames');
});

// ---- Whether a moment comes hangs on how long the chapter is; by ear nobody knows that, and the decks may come to say another ----
/** The story as the microphone tells it (story.ts): p comes 63% of the way in 64 beats of a groove or a peak, in 40 of a breakdown. */
function byEar(chapter: Chapter, b: number, drops: number): Story { return Object.assign({}, STORY_AT_REST, { chapter, beatsIn: b, p: 1 - Math.exp(-b / (chapter === 'breakdown' ? 40 : 64)), beatsLeft: null, toDrop: null, drops, source: 'microphone' as const }); }
function byDeck(chapter: Chapter, b: number, drops: number, length: number): Story { return Object.assign({}, STORY_AT_REST, { chapter, beatsIn: b, p: Math.min(1, b / length), beatsLeft: Math.max(0, length - b), toDrop: null, drops, source: 'decks' as const }); }
/** Feeds a show a story beat by beat, 30 frames a second, and says what popped and how much of the logo was hidden at the most. */
function feed(show: Show, from: number, to: number, tell: (b: number) => Story): { bad: string[]; most: number; last: Seen } {
  const dice = Math.random, bpm = 128, dt = 1 / 30, bad: string[] = [];
  Math.random = function () { return 0; };
  let s: Scene, was: Seen | null = null, most = 0;
  try { s = show.make(); s.resize(1920, 1080); s.enter(); } finally { Math.random = dice; }
  for (let b = from; b < to; b += dt * bpm / 60) {
    const bi = Math.floor(b), ph = b - bi, st = tell(b), quiet = st.chapter === 'breakdown';
    s.update(Object.assign({ audio: { time: 5 + b * 60 / bpm, dt, bpm, beatPos: b, beatPhase: ph, beatIndex: bi, beatInBar: bi % 4, barPhase: (bi % 4 + ph) / 4, beat: Math.exp(-ph * 5), kick: quiet ? 0 : Math.exp(-ph * 6), bass: quiet ? 0.1 : 0.6, mid: 0.4, high: 0.4,
      level: 0.5, intensity: quiet ? 0.15 : 0.9, dropFlash: 0, micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: quiet, onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false },
      t: (b - from) * 60 / bpm, beats: b - from, travel: b - from, dt, colors, variant: Math.floor(b / 16), story: st }, AT_REST) as unknown as Frame);
    const now = show.seen(s), what = was ? pop(show, was, now, 2) : '';
    if (what && bad.length < 5 && b > from + 1) bad.push('beat ' + b.toFixed(2) + ': ' + what);
    most = Math.max(most, inPicture(now) ? now.hidden : 1); was = now;
  }
  return { bad, most, last: was! };
}
for (const show of SHOWS) for (const [chapter, long] of [['groove', 200], ['breakdown', 130], ['peak', 140]] as Array<[Chapter, number]>) test(show.name + ', by ear: a ' + chapter + ' whose length nobody knows runs on for ' + long + ' beats, and no moment of it begins late or breaks off', function () {
  assert.deepEqual(feed(show, 0, long, function (b) { return byEar(chapter, b, chapter === 'peak' ? 1 : 0); }).bad, []);
});
for (const show of SHOWS) for (const [chapter, beat] of show.away) test(show.name + ': the length of the ' + chapter + ' turns out to be another, before its moment, inside it and after: nothing of it is switched', function () {
  const drops = chapter === 'peak' || chapter === 'outro' ? 1 : 0, bad: string[] = [];
  for (const at of [beat - 16, beat - 5, beat]) for (const [first, then] of [[0, 40], [0, 200], [200, 44], [44, 200], [100, 60]]) { // (0: by ear)
    const told = function (n: number, b: number): Story { return n ? byDeck(chapter, b, drops, n) : byEar(chapter, b, drops); };
    const p0 = told(first, at).p;   // (p goes on from where it stood, to 1 at the end that is known now: story.ts, join)
    const r = feed(show, Math.max(0, beat - 22), beat + 14, function (b) {
      if (b < at) return told(first, b);
      const st = told(then, b);
      return Object.assign(st, { p: then ? Math.min(1, p0 + (1 - p0) * (b - at) / Math.max(1, then - at)) : Math.max(p0, st.p) });
    });
    if (r.bad.length) bad.push((first || 'by ear') + ' to ' + (then || 'by ear') + ' beats at beat ' + at + ': ' + r.bad[0]);
  }
  assert.deepEqual(bad, []);
});
for (const show of SHOWS) for (const [chapter, beat] of show.away) test(show.name + ', on the decks: one hot cue forward inside the ' + chapter + ', by 8 and by 16 beats, from before its moment at beat ' + beat + ' and from inside it, pops nothing', function () {
  const bad: string[] = [], length = CHAPTERS.filter(function (x) { return x.chapter === chapter; }).map(function (x) { return x.toBeat - x.fromBeat; })[0];
  for (const from of [beat - 18, beat - 10, beat - 3, beat, beat + 4]) for (const by of [8, 16]) {
    if (from + by > length - 4) continue; // (that is no longer inside it)
    let was: Seen | null = null, cued = false, seen = 0;
    const { rig, deck } = onDeck(show, start(chapter) + from - (chapter === 'groove' ? 28 : 8), function (now, _s, r) {
      const st = r.director.cur.clock.story;
      if (was && cued && st.chapter === chapter) { seen++; const what = pop(show, was, now); if (what && bad.length < 12) bad.push('from beat ' + from + ' by ' + by + ', at ' + st.beatsIn.toFixed(2) + ': ' + what); }
      was = now;
    });
    while (deck.ms < ms(start(chapter) + from)) rig.step();
    cued = true; deck.ms = ms(start(chapter) + from + by); rig.run(6 * BEAT / 1000);
    assert.ok(seen > 30, 'looked at ' + seen + ' frames after the cue');
  }
  assert.deepEqual(bad, []);
});
test('Logo Tunnel, on the decks: one cue of eight beats back in a breakdown of 44, too short for its moment, switches nothing', function () {
  const parts = [['intro', 1], ['groove', 5], ['breakdown', 21], ['build', 32], ['drop', 40], ['outro', 62]].map(function ([chapter, bar]) { return { chapter: chapter as Chapter, bar: bar as number }; });
  const show = SHOWS[2], bad: string[] = [];
  let was: Seen | null = null, cued = false;
  const { rig, deck } = onDeck(show, 80 + 12, function (now, _s, r) { if (was && cued) { const what = pop(show, was, now); if (what) bad.push('beat ' + r.director.cur.clock.story.beatsIn.toFixed(2) + ': ' + what); } was = now; }, parts);
  while (deck.ms < ms(80 + 24)) rig.step();
  assert.equal(rig.director.cur.clock.story.chapter, 'breakdown');
  assert.ok(Math.abs(rig.director.cur.clock.story.beatsIn + (rig.director.cur.clock.story.beatsLeft || 0) - 44) < 1, 'it is 44 beats long');
  cued = true; deck.ms = ms(80 + 16); rig.run(10 * BEAT / 1000);
  assert.deepEqual(bad.slice(0, 4), []);
});

/** Plays `show` from `from` beats into the chapter, cues once (from this beat of it onto that one), and says at which beat of the track's own count the logo is first away after that. */
function awayFrom(show: Show, chapter: Chapter, beat: number, least: number, from: number, cue: [number, number] | null): number {
  let cued = !cue, first = NaN;
  const { rig, deck } = onDeck(show, start(chapter) + from, function (now, _s, r) {
    const st = r.director.cur.clock.story;
    if (cued && first !== first && st.chapter === chapter && st.beatsIn > beat - 16 && (inPicture(now) ? now.hidden : 1) >= least * 0.8) first = st.beatsIn;
  });
  if (cue) { while (deck.ms < ms(start(chapter) + cue[0])) rig.step(); deck.ms = ms(start(chapter) + cue[1]); rig.run(0.2); cued = true; }
  while (first !== first && deck.ms < ms(start(chapter) + beat + 8)) rig.step();
  return first;
}
for (const show of SHOWS) for (const [chapter, beat, least] of show.away) test(show.name + ', on the decks: after one hot cue inside the ' + chapter + ' the logo goes away where the track\'s own count says, at beat ' + beat, function () {
  const plain = awayFrom(show, chapter, beat, least, chapter === 'groove' ? -4 : 2, null);
  assert.ok(Math.abs(plain - beat) < 14, 'it goes away as the track simply plays, at beat ' + plain.toFixed(1));
  // back to the chapter's first beat from deep inside it, and eight beats back (as far as a loop may go)
  for (const cue of [[beat, 0], [14, 6]] as Array<[number, number]>) {
    const got = awayFrom(show, chapter, beat, least, chapter === 'groove' && cue[0] < 20 ? -4 : cue[0] - (chapter === 'groove' ? 20 : 6), cue);
    assert.ok(Math.abs(got - plain) < 1.5, 'cued from beat ' + cue[0] + ' back to ' + cue[1] + ': away at beat ' + got.toFixed(1) + ' of the track\'s count, not at ' + plain.toFixed(1));
  }
});
