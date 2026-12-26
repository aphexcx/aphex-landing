// ONE hot cue FORWARD inside a chapter, by 6, 8 or 16 beats: one table over all 24 scenes. A row says when the scene has its
// word covered or away, and which numbers place the word and whatever covers it. The cue comes three beats before such a
// moment, in the middle of it, and on the word's way back; on the page's own deck code (cdj.ts), on made-up tracks as long
// as real ones. Every frame after it is looked at: nothing that covers the word, and nothing of the word, moves further in
// a frame than it may; and as the track simply plays through the same moment it has to keep to the same limits. (A thing
// glides to its new state: it is never set there. What is not seen, before the frame and after it, may be anywhere.)
// What stays: a drop cuts, and at Rain Window's window a cue is a cut to where we stand then: there the cloud before the word is asked, not its place.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Frame, Scene, U } from '../src/visualizer/scene';
import { Hole } from '../src/visualizer/scenes/black-hole';
import { STRIDE } from '../src/visualizer/scenes/dancing-cubes';
import { CITY } from '../src/visualizer/scenes/iso-city';
import { liquidMetal } from '../src/visualizer/scenes/liquid-metal';
import { fogAt } from '../src/visualizer/scenes/neon-echo';
import { NixieDriver } from '../src/visualizer/scenes/nixie';
import { seaHeight } from '../src/visualizer/scenes/solines';
import { buildMap, TrackAnalysis } from '../src/visualizer/story/map';
import { BASE, BEAT, Cdj, Rig } from './cdj';
import { madeUp, Section } from './made-up-tracks';
import { SCENES } from './scenes';
import { behindCubes, camera, cloudHides, farLogoSeen, Fly, hides, hole, inTunnel, onPole, tunnelCovers } from './word-cover';

/** A number, the most it may move in a frame of 17 ms, and how much of what it places is to be seen (0..1; left out: all of it). */
type Part = [value: number, most: number, shown?: number];
/** What a frame shows: how much of the word is covered or away (0..1), and the numbers that place it and what covers it. */
interface Seen { gone: number; parts: Record<string, Part> }
/** A moment: a track, a chapter of it (with the drops before it), the beats of the chapter: three before it begins, in its middle, and on the word's way back.
 *  ('from the start': it is there from the chapter's first beats on: none of the cues comes before it.) */
type Moment = [track: keyof typeof TRACKS, chapter: string, before: number, inside: number, late: number, all?: 'from the start'];
interface Row { name: string; make?: () => Scene; see: (s: any, f: Frame) => Seen; moments: Moment[] }

const FIRST = BASE.beats[0].ms, msOf = function (b: number): number { return FIRST + b * BEAT; };
interface Track { a: TrackAnalysis; chapters: Array<{ name: string; from: number; to: number }> }
function made(sections: Section[]): Track {
  const a = madeUp(sections, { bpm: BASE.bpm, firstMs: FIRST });
  let n = 0;
  return { a, chapters: buildMap(a).chapters.map(function (c) { if (c.chapter === 'drop') n++; return { name: c.chapter + ' ' + n, from: Math.round(c.fromBeat), to: Math.round(c.toBeat) }; }) };
}
const TRACKS = {
  /** A groove of 160 beats, a peak of 208. */
  loud: made([['drums', 8], ['full', 40], ['pads', 8], ['rise', 8], ['full', 56], ['drums', 8]]),
  /** A breakdown of 192, an outro of 112. */
  calm: made([['drums', 8], ['full', 8], ['pads', 48], ['rise', 8], ['full', 16], ['drums', 28]]),
  /** Three drops. */
  three: made([['drums', 8], ['full', 16], ['pads', 16], ['rise', 8], ['full', 16], ['pads', 12], ['rise', 8], ['full', 16], ['pads', 8], ['rise', 8], ['full', 24], ['drums', 10]]),
};

const c01 = function (x: number): number { return Math.max(0, Math.min(1, x)); };
const smooth = function (a: number, b: number, x: number): number { const t = c01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const L = new THREE.Vector3(), R = new THREE.Vector3(), M = new THREE.Matrix4();
/** Where a word that is `half` wide to each side in its own measure stands in the picture (1: half the picture), and how wide it is there. */
function placed(cam: THREE.Camera, own: THREE.Matrix4, half: number): { x: number; y: number; wide: number } {
  cam.updateMatrixWorld();
  L.set(-half, 0, 0).applyMatrix4(own).project(cam); R.set(half, 0, 0).applyMatrix4(own).project(cam);
  return { x: (L.x + R.x) / 2, y: (L.y + R.y) / 2, wide: Math.hypot(R.x - L.x, (R.y - L.y) * 9 / 16) / 2 };
}
/** The word's place as parts of the table: `far` half pictures a frame at the most. */
function word(p: { x: number; y: number; wide: number }, far = 0.05, shown = 1): Record<string, Part> { return { 'the word, across': [p.x, far, shown], 'the word, up': [p.y, far, shown], 'the word, how wide': [p.wide, far, shown] }; }
const outside = function (p: { x: number; y: number; wide: number }): number { return c01((Math.max(Math.abs(p.x) - p.wide, Math.abs(p.y) - 0.45 * p.wide) - 0.9) * 10); };

const ROWS: Row[] = [
  { name: 'Rain Window', moments: [['three', 'groove 0', 11, 34, 42], ['three', 'groove 0', 20, 30, 37], ['three', 'peak 3', 14, 24, 28], ['three', 'peak 3', 34, 37.5, 39], ['three', 'peak 3', 46, 56, 60]], see: function (s) {
    const B = s.sky.uBody.value, scud = s.sky.uScud.value, W = s.sky.uCloudWord.value, storm = s.whole === false;
    const lies = scud.z * c01((scud.y + 0.65 - Math.abs(scud.x)) / 0.5), closed = cloudHides(s.sky), there = storm ? B.z * c01(1.4 + B.y) * c01((17 - B.x) / 3) : 0;   // (none of it is seen once it lies behind us, nor beyond 17 units)
    return { gone: storm ? closed : scud.z * c01(0.5 + (0.85 * scud.y - Math.abs(W.x - scud.x)) / 0.1), parts: {
      'the low cloud, where it is': [scud.x, 0.03, storm ? 0 : lies], 'the low cloud, how much of it': [storm ? 0 : lies, 0.08], 'the cloud in our way, how much of it': [B.z, 0.05, there], 'the cloud, its near side': [B.x, 0.35, there], 'the cloud, its far side': [B.y, 0.35, there], 'the cloud, how far it has closed over the word': [closed, 0.16], 'the towers before the word': [storm ? s.sky.uHeads.value : 0, 0.05], 'the word, how wide it is up there': [storm ? W.z / s.w.uTan.value.x : 0, 0.02],
    } };
  } },
  { name: 'Chillwave Planet', moments: [['loud', 'groove 0', 67, 83, 92], ['calm', 'breakdown 0', 31, 47, 58], ['calm', 'breakdown 0', 85, 100, 114], ['loud', 'peak 1', 36, 51, 60]], see: function (s) {
    const u = s.uniforms, box = u.uSignBox.value, planet = u.uTuck.value, tan = Math.tan(s.camera.fov * Math.PI / 360), turn = s.camera.quaternion.clone().invert(), parts: Record<string, Part> = {};
    let before = 0;
    [s.rocks[0], s.rocks[1], s.man].forEach(function (o: THREE.Object3D, i: number) {
      const at = o.position.clone().applyQuaternion(turn), far = Math.max(1, -at.z), x = at.x / far / tan * 9 / 16, y = at.y / far / tan, r = o.scale.x * (i === 2 ? 0.45 : 0.72) / far / tan, seen = o.visible && at.z < 0 ? c01((1 - Math.max(Math.abs(x) - r * 9 / 16, Math.abs(y) - r)) / 0.2) : 0;
      const what = ['the rock', 'the second rock', 'the man'][i];
      parts[what + ', across'] = [x, 0.05, seen * c01(r / 0.3)]; parts[what + ', up'] = [y, 0.05, seen * c01(r / 0.3)]; parts[what + ', how large'] = [r * seen, 0.15];
      if (seen > 0 && Math.hypot((x - box.x) * 16 / 9, y - box.y) < r + box.z) before = 1;
    });
    return { gone: Math.max(before, s.look.sink, s.look.tuck), parts: Object.assign(parts, word({ x: box.x, y: box.y, wide: box.z }, 0.05, s.look.sink > 0.98 || s.look.tuck > 0.98 ? 0 : 1), { 'how far it has gone down': [s.look.sink, 0.06], 'how far it is behind the planet': [s.look.tuck, 0.06], 'the planet before it': [planet.w / 400, 0.15] }) };
  } },
  { name: 'Solines', moments: [['loud', 'groove 0', 71, 85, 92], ['calm', 'breakdown 0', 2, 16, 34], ['loud', 'peak 1', 21, 34, 44], ['calm', 'build 0', 4, 22, 24], ['calm', 'build 0', 8, 20, 23], ['calm', 'build 0', 11, 22, 24]], see: function (s) {
    const u = s.u, sun = u.uSun.value, glass = u.uGlass.value, eye = s.camera.position.y, wave = u.uGiant.value;
    let lip = 0;
    for (let d = 0.8; d < 130; d *= 1.12) lip = Math.max(lip, (seaHeight(0, d, u.uSwp.value, u.uSwa.value, wave) - eye) / d);
    const over = function (y: number, wide: number): number { return c01(0.5 + (y - lip) / (0.42 * Math.max(wide, 0.01))); }, g = c01(glass.z), w = c01(sun.z), there = c01(g * over(glass.x, glass.y) + w * over(sun.x, sun.w));
    return { gone: 1 - there, parts: { 'how much of it is seen': [there, 0.14], 'the wave before it': [lip, 0.05], 'its glass, how high': [glass.x, 0.05, g], 'the sun, how high': [sun.x, 0.05, w], 'its glass': [g, 0.1], 'the sun': [w, 0.1] } };
  } },
  { name: 'Horizon', moments: [['calm', 'breakdown 0', 52, 110, 150], ['calm', 'build 0', 9, 20, 22]], see: function (s) {
    const u = s.u, cam = u.uCam.value, foc = u.uCam2.value.y, far = 150 / u.uMon.value.x, lift = u.uLift.value, bank = u.uBank.value, top = 2 * foc * Math.tan(Math.atan((36 - cam.x) / far) - cam.w);
    return { gone: Math.max(bank, c01(-lift / 36), top < -1 ? 1 : 0), parts: { 'the cloud before it': [bank, 0.05], 'how deep it stands in the ground': [lift / 40, 0.05], 'its place in the picture': [top, 0.05] } };
  } },
  { name: 'Galaxy', moments: [['calm', 'breakdown 0', 104, 132, 152], ['loud', 'peak 1', 61, 80, 90]], see: function (s) {
    const p = placed(s.camera, s.logo.matrixWorld, 10), eye = s.camera.position, ball = L.copy(eye).sub(s.u.uMoonC.value), stands = s.lv.moon > 0.5 && p.wide > 0.02;
    // (the moon we stand on, 22 round: how much of the word its ground hides, of 45 places)
    let under = 0;
    if (stands) for (let x = -4; x <= 4; x++) for (let y = -2; y <= 2; y++) { const d = R.set(2.4 * x, 1.2 * y, 0).applyMatrix4(s.logo.matrixWorld).sub(eye).normalize(), b = ball.dot(d); if (b < 0 && b * b > ball.lengthSq() - 22 * 22) under++; }
    return { gone: Math.max(under / 45, c01(1 - s.logo.scale.x / 0.5), outside(p)), parts: Object.assign(word(p, 0.05, c01(p.wide * 20)), { 'how wide the word is': [p.wide, 0.08], 'how far the heart has set': [s.lv.set, 0.05], 'the ground before it': [under / 45, 0.25] }) }; // (the ground's edge crosses a row of nine at once)
  } },
  { name: 'Black Hole', make: function () { return Object.assign(new Hole(), { name: 'Black Hole', story: { drop: 'own' }, enter() { /* */ }, resize() { /* */ } }) as unknown as Scene; }, moments: [['calm', 'breakdown 0', 50, 98, 140], ['loud', 'peak 1', 45, 64, 76], ['calm', 'outro 1', 30, 90, 94]], see: function (s) {
    const veil = s.u.uVeil.value, glow = s.u.uSignGlow.value, at = s.u.uCrown.value;
    return { gone: Math.max(veil, c01(1 - glow / 0.3), c01((at.z - 0.8) / 1)), parts: { 'the gas before it': [veil, 0.05], 'its light': [glow, 0.08], 'how far round the hole it lies': [Math.log(at.z), 0.08, glow], 'how high its letters are': [at.y / at.w, 0.05, glow], 'how far off the ring it stands': [at.x / at.w, 0.05, glow] } };
  } },
  { name: 'Nixie', make: function () { return Object.assign(new NixieDriver(), { name: 'Nixie', story: { drop: 'own' }, enter() { /* */ }, resize() { /* */ } }) as unknown as Scene; }, moments: [['loud', 'peak 1', 41, 54, 58], ['loud', 'peak 1', 95, 109, 118], ['three', 'peak 2', 13, 24, 28]], see: function (s) {
    const u = s.uniforms, far = u.uNxFar.value, half = far.w * (s.camera.position.z + 150) * u.uNxCamX.value.length(), sink = u.uNxSink.value, mid = (1 - sink) * (13 + u.uNxLift.value + half * 0.3) + sink * (s.camera.position.y - half * 0.95);
    const p = placed(s.camera, M.makeTranslation(0, mid, -150), half), horizon = R.set(0, s.camera.position.y, -150).project(s.camera).y, lit = u.uNxSky.value.map(function (v: THREE.Vector4) { return v.w; }), parts = word(p, 0.05, far.z);
    lit.forEach(function (v: number, i: number) { parts['its letter ' + i] = [v * far.z, 0.13]; });
    return { gone: Math.max(outside(p), 1 - far.z, 1 - (lit[0] + lit[1] + lit[2] + lit[3] + lit[4]) / 5, c01((horizon - p.y) / (0.4 * p.wide) + 0.5)), parts };
  } },
  { name: 'Particles', moments: [['loud', 'groove 0', 33, 46, 52], ['loud', 'peak 1', 49, 61, 66], ['loud', 'peak 1', 93, 108, 116]], see: function (s) {
    const S = s.u.uS.value, wing = S[9].x, wheel = S[9].y, front = 6.5 - 13 * smooth(0.4, 1, wing);
    return { gone: Math.max(smooth(0.5, 0.9, wheel), wing > 0 ? smooth(front - 1.4, front + 1.4, 0) : 0, smooth(0.5, 0.9, S[5].x)), parts: { 'its letters gone to ash': [S[5].x, 0.05], 'the wings before it': [wing, 0.05], 'its letters in the wheel': [wheel, 0.05] } };
  } },
  { name: 'Chamber', moments: [['loud', 'groove 0', 34, 49, 56], ['calm', 'breakdown 0', 33, 54, 68], ['calm', 'breakdown 0', 97, 120, 134], ['calm', 'outro 1', 15, 41, 56]], see: function (s) {
    const u = s.u, steam = u.uSteam.value, hall = u.uInHall.value, at = u.uHallPos.value, p = placed(s.camera, s.logo.matrix, 5);
    return { gone: Math.max(steam.x * (1 - hall) * (steam.y > 0.5 ? 0 : 1), outside(p), hall * c01((Math.abs(at.x) - 5) / 3), c01(1 - u.uLogoLight.value / 0.2)), parts: Object.assign(word(p, 0.09, 1 - outside(p)), { 'the steam before it': [steam.x * (1 - hall), 0.05], 'the hole that tears open in it': [steam.y, 0.05, steam.x * (1 - hall)], 'the way into the side aisle': [at.x / 8, 0.08, hall], 'its light': [u.uLogoLight.value, 0.08] }) };
  } },
  { name: 'Flythrough', moments: [['loud', 'groove 0', 10, 18, 21], ['loud', 'groove 0', 36, 48, 55], ['calm', 'breakdown 0', 94, 106, 112], ['calm', 'outro 1', 10, 20, 24]], see: function (s) {
    const u = (s as Fly).shellU, dest = (s as Fly).bgU.uDest.value, bank = (s as Fly).bgU.uBank.value, there = farLogoSeen(s), dug = tunnelCovers(s).reduce(function (n, x) { return n + x; }, 0) / 117;
    return { gone: 1 - there, parts: { 'how much of the far logo is seen': [there, 0.3], 'the picture a tunnel covers': [dug, 0.27], 'a tunnel': [u.uTunnel.value > 0.01 ? u.uShell!.value : 0, 0.15, dug], 'the far logo': [dest.y, 0.16], 'the far logo, how wide': [dest.x, 0.05, dest.y], 'the bank of cloud': [bank.x, 0.08, bank.y], 'how much of the bank': [bank.y, 0.08] } }; // (a tunnel's end rushes past in three or four frames, and after a cue early in a breakdown we go up through the clouds in six)
  } },
  { name: 'Neon Echo', moments: [['loud', 'groove 0', 40, 54, 62], ['calm', 'breakdown 0', 112, 140, 162], ['loud', 'peak 1', 33, 45, 50]], see: function (s) {
    const tubes = s.uTubeOn.value, on = tubes.reduce(function (n: number, x: number) { return n + x; }, 0) / tubes.length, fog = s.uFog.value.x, p = placed(s.camera, s.body.matrix, 5), deep = c01(0.5 + (-2.25 - R.set(0, 0, 0).applyMatrix4(s.body.matrix).y) / 2);
    const under = [-1, 0, 1].reduce(function (n, x) { return n + fogAt(fog, (p.x + x * p.wide) / 2 + 0.5) / 3; }, 0);
    return { gone: Math.max(1 - on, under, deep), parts: Object.assign(word(p, 0.05, on), { 'its tubes': [on, 0.15], 'the fog before it': [under, 0.1], 'how deep it is under water': [deep, 0.08] }) };
  } },
  { name: 'Iso City', moments: [['loud', 'groove 0', 17, 32, 38], ['loud', 'peak 1', 61, 80, 86], ['calm', 'build 0', 12, 23, 25]], see: function (s) {
    const u = s.u, t = u.uTile.value, right = u.uRight.value, up = u.uUp.value, zoom = s.camera.top * 2, bank = u.uBank.value, ship = u.uShip.value, m = u.uPlane.value.elements, flies = function (x: number, y: number, z: number): [number, number] { return [((x - t.x) * right.x + (z - t.y) * right.z) / zoom * 9 / 8, 2 * ((x - t.x) * up.x + y * up.y + (z - t.y) * up.z) / zoom]; };
    const at = flies(ship.x, ship.y, ship.z), plane = flies(m[12], m[13], m[14]), clouds = c01((1.2 - Math.abs(bank.x)) / 0.2), wing = Math.abs(plane[0]) < 1.1 && Math.abs(plane[1]) < 1.1 ? 1 : 0;
    // (the roofs that stand before the word: of nine places along it)
    const F = u.uView.value, flat = Math.hypot(F.x, F.z), wide = ship.w; let behind = 0;
    for (let k = -4; k <= 4; k++) if (s.plan.buildings.some(function (b: { x: number; z: number; r: number }, i: number) {
      const x = near(ship.x + right.x * k * wide / 4 - b.x), z = near(ship.z + right.z * k * wide / 4 - b.z), far = (x * F.x + z * F.z) / flat;
      return far > 0 && far * -F.y / flat < s.state[i * 4] - ship.y && Math.abs(x * right.x + z * right.z) < 0.7 * b.r;
    })) behind++;
    return { gone: Math.max(clouds * c01(1.6 - 2.5 * Math.abs(bank.x)), behind / 9), parts: { 'the clouds, across': [2 * bank.x, 0.06, clouds], 'the clouds, up': [2 * bank.y, 0.06, clouds], 'the plane, across': [plane[0], 0.06, wing], 'the plane, up': [plane[1], 0.06, wing], 'the roofs before it': [behind / 9, 0.35], 'how far a roof has gone up or down': [risen(s), 1.1], 'the word, across': [at[0], 0.06], 'the word, up': [at[1], 0.06] } };
  } },
  { name: 'Cyber Fuji', moments: [['loud', 'peak 1', 30, 46, 56], ['calm', 'build 0', 4, 18, 22], ['calm', 'breakdown 0', 50, 96, 120]], see: function (s) {
    const f = uniformsOf(s), smother = f.uSmother.value as THREE.Vector3, smoke = smother.x < 0.03 ? 0 : smother.x, over = c01(s.logo.position.y / (2 * s.logo.scale.x) + 0.5), mist = f.uBank.value as number;
    s.logo.updateMatrix();
    return { gone: Math.max(mist, 1 - over, smoke - smoke * smother.y), parts: Object.assign(word(placed(s.camera, s.logo.matrix, 5), 0.1, over), { 'how far it stands out of the lake': [over, 0.1], 'the mist before it': [mist, 0.08], 'the smoke over it': [smoke, 0.08], 'how far that has lifted': [smoke * smother.y, 0.08] }) };
  } },
  { name: 'Liquid Metal', make: function () { const s: any = liquidMetal(); return Object.assign(s, { update: function (f: Frame) { s.desc.onFrame(f, s); }, enter() { /* */ }, resize() { /* */ } }) as Scene; }, moments: [['loud', 'peak 1', 32, 44, 56], ['calm', 'breakdown 0', 64, 84, 104]], see: function (s) {
    const u = s.uniforms, a = u.lmLetA.value, h = 0.4 * a.x, over = c01((a.z + h / 2) / h), lit = u.lmLetB.value.w, parts: Record<string, Part> = { 'how far it stands out of the metal': [over, 0.1], 'its light': [lit, 0.1], 'its line of light': [u.lmOut.value.y, 0.1], 'the wave over it': [3 * u.lmWave.value.y, 0.1] };
    return { gone: Math.max(1 - over, 1 - c01(lit / 0.9)), parts };
  } },
  { name: 'Zoom Through', moments: [['loud', 'peak 1', 8, 24, 36], ['calm', 'breakdown 0', 3, 10, 16], ['calm', 'breakdown 0', 70, 110, 150]], see: function (s) {
    const u = s.u, dark = u.uGone.value, webb = s.webb.mesh.matrix.elements, to = u.uCamM.value.elements, up = u.uLad.value.x;
    const d = [webb[12] - u.uRo.value.x, webb[13] - u.uRo.value.y, webb[14] - u.uRo.value.z], x = d[0] * to[0] + d[1] * to[1] + d[2] * to[2], y = d[0] * to[3] + d[1] * to[4] + d[2] * to[5], z = d[0] * to[6] + d[1] * to[7] + d[2] * to[8], near = z > 0.2 && Math.abs(x / z) < 1.6 && Math.abs(y / z) < 1.2 ? up : 0;
    return { gone: Math.max(dark, up * c01(1.4 - 2 * Math.abs(x / z))), parts: { 'how dark the next one is': [dark, 0.06], 'the telescope, across': [x / Math.max(z, 0.2), 0.12, near], 'the telescope, up': [y / Math.max(z, 0.2), 0.12, near] } };
  } },
  { name: 'Dancing Cubes', moments: [['loud', 'groove 0', 31, 44, 53], ['calm', 'breakdown 0', 92, 105, 114], ['loud', 'peak 1', 42, 55, 62], ['calm', 'outro 1', 41, 54, 62]], see: function (s, f) {
    const q = behindCubes(s), shown = q.hidden > 0.95 ? 0 : 1, o = s.plan.holds[0] * STRIDE, block = R.set(s.cubes[o], s.cubes[o + 1], s.cubes[o + 2]).project(s.camera), ice = s.cubes[o + 10] > 0.5 && block.z < 1 && Math.abs(block.x) < 1.4 && Math.abs(block.y) < 1.6 ? 1 : 0;
    return { gone: Math.max(q.hidden, outside(q)), parts: Object.assign(word(q, 0.06, shown), { 'how far it has run ahead': [s.pose.lost, 0.06], 'how far it is under the cubes': [s.pose.under, 0.06], 'the great block, across': [block.x, 0.06, ice], 'the great block, up': [block.y, 0.06, ice], 'what of it is behind cubes': [q.hidden, f.audio.beatPhase < 0.2 ? 0.72 : 0.3] }) }; // (a near cube that grows on the kick covers up to 0.71 of it in a frame of plain play, off the kick 0.21)
  } },
  { name: 'Sign', moments: [['loud', 'groove 0', 17, 22, 24], ['calm', 'breakdown 0', 94, 102, 107], ['calm', 'outro 1', 58, 66, 71]], see: function (s) {
    const q = onPole(s), shown = q.hidden > 0.95 || !q.wide ? 0 : 1;
    return { gone: Math.max(q.hidden, outside(q)), parts: Object.assign(word({ x: q.x, y: q.y, wide: q.wide }, 0.06, shown), { 'what of it is hidden': [q.hidden, 0.4] }) }; // (left early it is lifted in a second, past their heads in a few frames)
  } },
  { name: 'Logo Tunnel', moments: [['loud', 'groove 0', 31, 43, 49], ['calm', 'breakdown 0', 66, 110, 128], ['loud', 'peak 1', 30, 48, 58]], see: function (s) {
    const q = inTunnel(s), shown = q.hidden > 0.95 ? 0 : 1;
    return { gone: Math.max(q.hidden, outside(q)), parts: Object.assign(word(q, 0.06, shown), { 'what of it is hidden': [q.hidden, 0.34], 'the lamps': [q.lamps || 0, 0.08] }) }; // (the bend's wall takes up to 0.32 of it in a frame of plain play)
  } },
  { name: 'Machine', moments: [['loud', 'groove 0', 23, 45, 58], ['calm', 'build 0', 7, 20, 22], ['loud', 'peak 1', 126, 142, 152]], see: function (s) {
    const f = uniformsOf(s), core = s.s.into, gyro = s.s.gyro, bands = (f.uSwing.value as THREE.Vector4).x, logo = s.scene.children.filter(function (o: any) { return Array.isArray(o.material); })[0];
    const rings = f.uGimR.value as THREE.Vector3, at = R.setFromMatrixPosition((f.uGimM.value as THREE.Matrix4[])[0]).z, place = placed(s.camera, logo.matrixWorld, 5);
    return { gone: Math.max(core, gyro, bands), parts: Object.assign(word(place, 0.06), { 'the core that draws it in': [core, 0.08], 'the rings before it': [gyro, 0.08], 'the bands before it': [bands, 0.08], 'how large the rings are': [rings.x / 6, 0.08], 'where the rings are': [at / 6, 0.1] }) };
  } },
  { name: 'Fractal Pyramid', moments: [['loud', 'groove 0', 39, 52, 61], ['calm', 'breakdown 0', 3, 30, 60], ['loud', 'peak 1', 24, 38, 44], ['calm', 'build 0', 12, 22, 24], ['calm', 'outro 1', 3, 50, 80]], see: function (s) {
    const u = s.u, shut = u.uShut.value * c01(s.look.gift) * (1 - c01(s.look.open));
    s.logoMesh.updateMatrixWorld();
    return { gone: Math.max(1 - u.uKeep.value, shut), parts: Object.assign(word(placed(s.camera, s.logoMesh.matrixWorld, 5), 0.05), { 'the swarm before it': [1 - u.uKeep.value, 0.08], 'the gift that shuts on it': [shut, 0.08], 'the rosette': [u.uRose.value, 0.08], 'the light in the glass': [u.uThru.value, 0.08] }) };
  } },
  { name: 'Chrome', moments: [['loud', 'groove 0', 39, 53, 61], ['calm', 'breakdown 0', 17, 26, 33], ['loud', 'peak 1', 21, 36, 41]], see: function (s) {
    const S = s.S, P = s.shown, b = S.uBallC.value, great = S.uGreat.value, seen = great < 1 ? S.uGreatS.value * smooth(0, 0.3, S.uBeads.value.x) * c01(great / 0.05) * c01((1 - great) / 0.1) : 0, h = S.uLogoH.value, from = Math.max(8.5, h + 6), high = (from + 2.6) * (1 - great) - 1.6;
    return { gone: Math.max(P.dip, P.inball, seen > 0 && Math.abs(high - h) < 3 ? 1 : 0), parts: Object.assign(word(placed(s.camera, s.logoRig.matrix, 5), 0.06), { 'how far it has gone under the mirror': [P.dip, 0.08], 'how far it is in the ball': [P.inball, 0.08], 'the ball, where': [b.z / 8, 0.08], 'the ball, how large': [b.w / 6, 0.08], 'the great bead, how high': [high / 10, 0.03, seen], 'the great bead, how large': [seen, 0.12] }) };
  } },
  { name: 'Shaderlamp', moments: [['loud', 'groove 0', 36, 46, 48], ['loud', 'peak 1', 36, 46, 49], ['calm', 'breakdown 0', 62, 96, 124], ['calm', 'outro 1', 62, 90, 94]], see: function (s) {
    const w = s.uWave.value;
    return { gone: 1 - hole(s), parts: { 'the hole in the valve': [hole(s), 0.06], 'the swallow that runs to us': [w.x, 0.03], 'where it is': [w.y / 3.2, 0.03, w.z], 'its light': [w.z, 0.1] } };
  } },
  { name: 'Letters', moments: [['loud', 'groove 0', 75, 85, 94], ['loud', 'peak 1', 17, 28, 32], ['calm', 'outro 1', 25, 44, 54]], see: function (s) {
    const c = camera(s), wall = s.slabU.uRise.value;
    return { gone: Math.max(wall, c01((c.off - 0.3) / 0.3)), parts: { 'the wall before it': [wall, 0.05], 'how far we turn': [c.turned, 0.12], 'how far we go': [c.went, 3] } };
  } },
  { name: 'Lattice', moments: [['loud', 'groove 0', 17, 26, 32], ['loud', 'peak 1', 27, 40, 48], ['calm', 'breakdown 0', 14, 26, 44, 'from the start'], ['calm', 'outro 1', 50, 56, 61]], see: function (s) {
    const h = hides(s), c = camera(s);
    // (after a cue the small ones rush past us to their new places: then as much of them may come and go in a frame as before any hid the big one)
    return { gone: h.hidden, parts: { 'what comes and goes before it': [h.grown, 1.05], 'how far a small one flies': [h.gone, 7], 'how far we turn': [c.turned, 0.03], 'how far we go': [c.went, 0.6], 'the sun': [s.u.uSun.value.y, 0.012] } };
  } },
];

const near = function (d: number): number { return d - CITY * Math.floor(d / CITY + 0.5); }; // (Iso City goes round and round)
/** Iso City: the farthest any roof near the word went up or down, added up frame by frame (one that passes before it covers a third of it at once). */
const roofs = new WeakMap<object, { was: Float32Array; sum: number }>();
function risen(s: any): number {
  const n = s.plan.buildings.length, ship = s.u.uShip.value, k = roofs.get(s) || { was: Float32Array.from({ length: n }, function (_, i) { return s.state[i * 4]; }), sum: 0 };
  let most = 0;
  for (let i = 0; i < n; i++) { const b = s.plan.buildings[i], h = s.state[i * 4]; if (Math.hypot(near(b.x - ship.x), near(b.z - ship.z)) < 14) most = Math.max(most, Math.abs(h - k.was[i])); k.was[i] = h; }
  k.sum += most; roofs.set(s, k);
  return k.sum;
}
/** Every uniform of a scene's meshes, by name. */
const found = new WeakMap<object, Record<string, { value: unknown }>>();
function uniformsOf(s: Scene): Record<string, { value: unknown }> {
  let u = found.get(s);
  if (!u) { u = {}; s.scene.traverse(function (o) { const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined; for (const x of ([] as THREE.ShaderMaterial[]).concat(m || [])) if (x.uniforms) Object.assign(u!, x.uniforms); }); found.set(s, u); }
  return u;
}
/** Plays a track from `up` beats before beat `at` of a chapter; there the DJ cues `by` beats on (0: does nothing); and `on` beats more. `each` sees every frame from two beats before the cue on. */
function play(row: Row, m: Moment, at: number, by: number, on: number, each: (now: Seen, chapter: string, beat: number, after: boolean) => void): void {
  const t = TRACKS[m[0]], c = t.chapters.filter(function (x) { return x.name === m[1]; })[0], up = !c ? 0 : Math.min(c.from + at, at - m[2] + (m[1].startsWith('groove') ? 28 : 10));   // (it plays from well before the moment: a show that comes on in a groove tells 16 beats of intro first)
  assert.ok(c, 'the track has a ' + m[1] + ': ' + JSON.stringify(t.chapters));
  const dice = Math.random; let seed = 12345;
  Math.random = function () { seed = seed * 16807 % 2147483647; return seed / 2147483647; };
  try {
    const s = row.make ? row.make() : SCENES.filter(function (x) { return x.name === row.name; })[0], r = new Rig({}, [row.name]), d = new Cdj(1, false);
    (r.director.cur.scene as unknown as { story: unknown }).story = s.story;
    d.load(t.a, 0.05, msOf(c.from + at - up), true); d.onAir = d.master = true; r.cdjs.push(d);
    U.uRes.value.set(1920, 1080);
    s.enter(); s.resize(1920, 1080);
    let watch = false, after = false, n = 0, missed = 0;
    r.each = function () {
      if (!r.lead) return;
      const f = r.director.cur.frame as Frame;
      if (!watch && n++ % 3) { missed += f.dt; return; }   // (on the way there every third frame does)
      s.update(missed ? Object.assign({}, f, { dt: f.dt + missed }) : f); missed = 0;
      if (watch) each(row.see(s, f), f.story.chapter + ' ' + f.story.drops, f.story.beatsIn, after);
    };
    r.run((up - 2) * BEAT / 1000);
    watch = true; r.run(2 * BEAT / 1000);
    if (by) { after = true; d.ms = msOf(c.from + at + by); }
    r.run(on * BEAT / 1000);
  } finally { Math.random = dice; }
}
/** What of a scene moved further than it may from one frame to the next. */
function steps(was: Seen, now: Seen): string[] {
  return Object.keys(now.parts).filter(function (k) {
    const a = was.parts[k], b = now.parts[k];
    const x = a && a[2] !== undefined ? a[2] : 1, y = b[2] !== undefined ? b[2] : 1;
    return a && (Math.min(x, y) > 0.05 || Math.max(x, y) > 0.5) && !(Math.abs(b[0] - a[0]) <= b[1]); // (seen in both frames; or plainly seen in one, and out of nowhere, or into it)
  }).map(function (k) { return k + ' goes from ' + was.parts[k][0].toFixed(3) + ' to ' + now.parts[k][0].toFixed(3); });
}

test('the table has a row for every scene of the page', function () {
  assert.deepEqual(ROWS.map(function (r) { return r.name; }).sort(), SCENES.map(function (s) { return s.name; }).sort());
});
for (const row of ROWS) test(row.name + ': after ONE hot cue forward by 6, 8 or 16 beats, from before, inside and late in every moment that has the word covered or away, nothing of it and nothing that covers it steps in a frame', function () {
  const wrong: string[] = [];
  let cues = 0;
  for (const m of row.moments) {
    const [, chapter, before, inside, late, all] = m;
    // as the track simply plays: the word goes, and the limits hold
    let was: Seen | null = null, first = NaN, there = NaN;
    play(row, m, before, 0, late - before + 8, function (now, ch, b) {
      if (ch !== chapter) { was = null; return; }
      if (b <= before && !(first <= now.gone)) first = now.gone;
      if (Math.abs(b - inside) < 0.5 && !(there >= now.gone)) there = now.gone;
      if (was) for (const x of steps(was, now)) wrong.push('as it plays, ' + chapter + ' beat ' + b.toFixed(2) + ': ' + x);
      was = now;
    });
    if (!((first < 0.5 || all) && there > 0.5)) wrong.push(chapter + ': the word is not there at beat ' + before + ' (' + first.toFixed(2) + ' of it gone), or not gone at ' + inside + ' (' + there.toFixed(2) + ')');
    let other = 0;
    for (const at of [before, inside, late]) for (const by of [6, 8, 16]) {
      let last: Seen | null = null, first: Seen | null = null, frames = 0, gone = 0, told = 0;
      play(row, m, at, by, 7, function (now, ch, b, after) {
        if (!after) { gone = now.gone; first = now; }
        else if (ch !== chapter) { last = null; return; }   // (cued past its end: that is another table's)
        else { frames++; if (last) for (const x of steps(last, now)) if (told++ < 2) wrong.push(chapter + ', cued from ' + at + ' to ' + (at + by) + ', at beat ' + b.toFixed(2) + ': ' + x); }
        last = now;
      });
      if (at === inside && !(gone > 0.5)) wrong.push(chapter + ', beat ' + at + ': the word is not gone as the cue comes: ' + gone.toFixed(2));
      if (frames > 60) cues++;
      if (first && last && steps(first, last).length) other++;
    }
    // (a row that could not see it is no row: from before a cue to some beats after it something has moved further than it may in a frame)
    if (!(other >= 2)) wrong.push(chapter + ' from beat ' + before + ': after ' + other + ' of its cues only is anything where the table sees it another than before');
  }
  assert.deepEqual(wrong.slice(0, 14), [], wrong.length + ' in ' + cues + ' cues');
  assert.ok(cues >= 4 * row.moments.length, cues + ' cues inside its chapters');
});
