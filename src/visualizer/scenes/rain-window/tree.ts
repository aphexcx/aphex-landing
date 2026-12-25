// The tree by the lake and the swing on its bough. A scanned tree (its trunk, its twigs), and every one of its leaves: some
// thirty thousand places, each one of fifteen scanned leaves.

import * as THREE from 'three';
import { groundAt, Kit, mat, mesh, Part, TREE } from './contract';

const TREE_VS = /* glsl */ `
varying vec3 vP, vN; varying vec2 vT;
uniform mat4 uTree;
void main() { vec4 p = uTree * vec4(position, 1.0); vP = p.xyz; vN = mat3(uTree) * normal; vT = uv; gl_Position = projectionMatrix * viewMatrix * p; }`;
const BARK_FS = /* glsl */ `
uniform sampler2D uBark;
varying vec3 vP, vN; varying vec2 vT;
void main() { gl_FragColor = vec4(hazed(lit(texture2D(uBark, vT).rgb, unit(vN), unit(uStand - vP), 0.85, 0.8, 0.0, shadeAt(vP)), vP), 1.0); }`;
const LEAF_VS = /* glsl */ `
attribute vec3 aAt; attribute vec4 aTurn; attribute float aSize;
varying vec3 vP, vN; varying vec2 vT;
uniform mat4 uTree;
vec3 turned(vec3 v, vec4 q) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec4 p = uTree * vec4(aAt + turned(position, aTurn) * aSize * 0.12, 1.0);
  vP = p.xyz; vN = mat3(uTree) * turned(normal, aTurn); vT = uv;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;
const LEAF_FS = /* glsl */ `
uniform sampler2D uLeaf;
varying vec3 vP, vN; varying vec2 vT;
void main() {
  vec4 c = texture2D(uLeaf, vec2(vT.x * 2048.0 / 1680.0, vT.y));
  vec3 n = unit(gl_FrontFacing ? vN : -vN);
  gl_FragColor = vec4(hazed(lit(mix(c.rgb, uLand * 0.9, 0.35), n, unit(uStand - vP), 0.5, 0.7, 0.8, shadeAt(vP)), vP), c.a);
}`;
const SHADE_FS = 'void main() { gl_FragColor = vec4(1.0); }';

export class Tree implements Part {
  outside: THREE.Object3D[] = [];
  shades: THREE.Object3D[] = [];
  private uTree = { value: new THREE.Matrix4() };
  constructor(kit: Kit) {
    const at = new THREE.Vector3(TREE[0], groundAt(TREE[0], TREE[1]) - 0.05, TREE[1]);
    this.uTree.value.compose(at, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI), new THREE.Vector3(2.1, 2.1, 2.1));
    const own = { uTree: this.uTree, uBark: { value: kit.stock.picture('bark.webp', { repeat: true, colour: true }) }, uLeaf: { value: kit.stock.picture('leaf.webp', { colour: true }) } };
    const bark = mat(kit, TREE_VS, BARK_FS, own), leaf = mat(kit, LEAF_VS, LEAF_FS, own, { side: THREE.DoubleSide, alphaToCoverage: true });
    const barkShade = mat(kit, TREE_VS, SHADE_FS, own), leafShade = mat(kit, LEAF_VS, SHADE_FS, own, { side: THREE.DoubleSide });
    const wood = [new THREE.BufferGeometry(), new THREE.BufferGeometry()], leaves = Array.from({ length: 15 }, function () { return new THREE.InstancedBufferGeometry(); });
    wood.forEach((g) => { this.outside.push(mesh(g, bark, 4)); this.shades.push(mesh(g, barkShade)); });
    leaves.forEach((g) => { g.instanceCount = 0; this.outside.push(mesh(g, leaf, 5)); this.shades.push(mesh(g, leafShade)); });
    kit.stock.model('tree.bin.gz', function (p) {
      p.into(wood[0], 'trunk'); p.into(wood[1], 'twigs');
      const places = p.places('leaf.p'), turns = p.numbers('leaf.q') as Int16Array, sizes = p.numbers('leaf.s') as Uint8Array, counts = p.numbers('leaf.k');
      const sp = p.numbers('shape.p') as Float32Array, sn = p.numbers('shape.n') as Float32Array, st = p.numbers('shape.t') as Float32Array, si = p.numbers('shape.i') as Uint16Array;
      let from = 0;
      leaves.forEach(function (g, k) {
        const n = counts[k], V = 21, I = 72;
        g.setAttribute('position', new THREE.BufferAttribute(sp.slice(k * V * 3, (k + 1) * V * 3), 3));
        g.setAttribute('normal', new THREE.BufferAttribute(sn.slice(k * V * 3, (k + 1) * V * 3), 3));
        g.setAttribute('uv', new THREE.BufferAttribute(st.slice(k * V * 2, (k + 1) * V * 2), 2));
        g.setIndex(new THREE.BufferAttribute(si.slice(k * I, (k + 1) * I), 1));
        g.setAttribute('aAt', new THREE.InstancedBufferAttribute(places.slice(from * 3, (from + n) * 3), 3));
        g.setAttribute('aTurn', new THREE.InstancedBufferAttribute(turns.slice(from * 4, (from + n) * 4), 4, true));
        g.setAttribute('aSize', new THREE.InstancedBufferAttribute(sizes.slice(from, from + n), 1, true));
        g.instanceCount = n;
        from += n;
      });
    });
  }
}
