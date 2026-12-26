// Rain Window's photograph (src/visualizer/scenes/rain-window/photo.ts), without a GPU: a stand-in for the renderer draws nothing
// and says what it was given.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Now } from '../src/visualizer/scenes/rain-window/contract';
import { Photo } from '../src/visualizer/scenes/rain-window/photo';
import { Player } from './rain-window-player';

interface Within { photo: Photo; viewPass: THREE.Scene; shadePass: THREE.Scene; outside: THREE.PerspectiveCamera; sky: { update: (n: Now) => void } }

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
