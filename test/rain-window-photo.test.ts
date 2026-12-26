// Rain Window's photograph (src/visualizer/scenes/rain-window/photo.ts), without a GPU: a stand-in for the renderer draws nothing
// and says what it was given.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { initEnv } from '../src/visualizer/scenes/kit';
import { Now } from '../src/visualizer/scenes/rain-window/contract';
import { Photo } from '../src/visualizer/scenes/rain-window/photo';
import { Player, told } from './rain-window-player';

test('Rain Window: what the sun sees of the ground is drawn once before anything reads it, though the intro begins in the clouds; then not again until we are out of them; and anew when the GPU has lost it', function () {
  const none = function (): void { /* no GPU here */ }, lost: Array<() => void> = [];
  let to: THREE.WebGLRenderTarget | null = null, drawn: Array<THREE.WebGLRenderTarget | null> = [];
  const renderer = {
    domElement: { addEventListener: function (_: string, f: () => void) { lost.push(f); } }, autoClear: true, getRenderTarget: function () { return null; }, setRenderTarget: function (t: THREE.WebGLRenderTarget | null) { to = t; }, setClearColor: none, clear: none,
    render: function () { drawn.push(to); },
  };
  try { initEnv(renderer as unknown as THREE.WebGLRenderer); } catch { /* (it is the page's renderer from its first line on; what it lights a room with needs a GPU) */ }
  const p = new Player(150), s = p.scene as unknown as { shade: THREE.WebGLRenderTarget; view: THREE.WebGLRenderTarget; stock: { load: () => Promise<void> } };
  s.stock.load = function () { return Promise.resolve(); };
  void p.scene.load();
  const shades = function (into: number): number { drawn = []; p.step(told('intro', into, 32, 0)); assert.ok(drawn.includes(s.view), 'the picture is drawn'); return drawn.indexOf(s.shade); };
  const first = shades(0);
  assert.ok(first >= 0 && first < drawn.indexOf(s.view), 'on the first frame, and before the picture: ' + first);
  assert.equal(shades(0.05), -1, 'up in the clouds not again');
  lost.forEach(function (f) { f(); });
  assert.ok(shades(0.1) >= 0, 'lost, and drawn anew');
  p.play('intro', 25, 0, { into: 0.1, len: 32 });
  assert.ok(shades(26) >= 0, 'on the ground on every frame');
});

interface Within {photo: Photo; viewPass: THREE.Scene; shadePass: THREE.Scene; outside: THREE.PerspectiveCamera; sky: { update: (n: Now) => void } }

test('Rain Window: once the photograph is taken the two in it are back in their own passes, where the page\'s warm-up looks for a shader that does not run', function () {
  const p = new Player(150), s = p.scene as unknown as Within, none = function (): void { /* no GPU here */ }, update = s.sky.update.bind(s.sky), given = new Set<THREE.Object3D>();
  let now: Now | null = null;
  s.sky.update = function (n: Now) { now = n; update(n); };
  p.play('groove', 0.1, 0, { len: 64, dropAhead: 200 });
  const meshes = function (): number[] { return s.photo.passes.map(function (o) { let n = 0; o.traverse(function (q) { if (q instanceof THREE.Mesh) n++; }); return n; }); };
  const before = meshes(), outside = s.viewPass.children.length, shades = s.shadePass.children.length, own = s.photo.passes.map(function (o) { return o.children[0]; });
  assert.ok(before.every(function (n) { return n === 1; }), 'before: ' + before);
  const renderer = {
    domElement: { addEventListener: none }, autoClear: true, getRenderTarget: function () { return null; }, setRenderTarget: none, setClearColor: none, clear: none,
    render: function (o: THREE.Object3D) { o.traverse(function (q) { given.add(q); }); },
  };
  s.photo.shoot(renderer as unknown as THREE.WebGLRenderer, s.viewPass, s.outside, { shades: s.shadePass, parts: [], now: now! });
  assert.deepEqual(meshes(), before, 'after');
  assert.ok(own.every(function (o) { return given.has(o); }), 'all of them were drawn for it');
  assert.equal(s.viewPass.children.length, outside, 'and they are nowhere else');
  assert.equal(s.shadePass.children.length, shades);
});
