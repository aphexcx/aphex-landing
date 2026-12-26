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
import { BEAT, Cdj, MAP, ms, named, Rig } from './cdj';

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
      return { update: function (f) { desc.onFrame!(f, s); }, see: function () {
        const a = v4(u, 'lmLetA'), b = v4(u, 'lmLetB'), h = 0.4 * a.x;
        return { over: Math.min(1, Math.max(0, (a.z + h / 2) / h)), lit: b.w, line: v4(u, 'lmOut').y, wave: 3 * v4(u, 'lmWave').y };
      } };
    },
    there: function (s) { return Math.min(s.over, s.lit); } },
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

/** The made-up track of cdj.ts on a deck from beat `from` on, `beats` of it; at beat `at` the DJ cues to beat `to`. */
function decked(row: Row, from: number, beats: number, at: number, to: number, each: (s: Seen, chapter: string, beat: number) => void): void {
  const r = new Rig({ 'A|nobody|167': 'x' }, [row.name, 'Horizon']), c = new Cdj(1), s = row.make();
  const colors = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.2, 0.6, 1), c: new THREE.Color(0.05, 0.1, 0.4) };
  r.send({ t: 'track', deck: 1, analysis: named('A') });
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
      decked(row, from, beats, at, to, function (s, now, beat) {
        const label = (at < 0 ? 'played on' : 'cued from beat ' + at + ' to ' + to) + ', ' + now + ' at beat ' + beat.toFixed(2);
        // (a drop is one hit, and the word is its light: there it may come at once, also when the DJ cues back onto it)
        const hits = now === 'drop' && (chapter !== 'drop' || MAP.chapters.some(function (c) { return c.chapter === 'drop' && beat >= c.fromBeat && beat < c.fromBeat + 1.5; }));
        if (was && !hits) for (const k of Object.keys(s)) if (Math.abs(s[k] - was[k]) > 0.14 && told++ < 2) bad.push(label + ': ' + k + ' goes from ' + was[k].toFixed(2) + ' to ' + s[k].toFixed(2));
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
