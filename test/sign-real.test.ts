// What is real in the Sign's festival (src/visualizer/scenes/sign-real.ts), without a GPU: the files it is made of, who of
// the crowd stands where, and that everyone the camera sees is drawn, once.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import * as THREE from 'three';
import { Packed } from '../src/visualizer/stock';
import { BODY, Fineness, PEOPLE, Rows, placeHash, whoStands } from '../src/visualizer/scenes/sign-real';
import { Sign, mouldHeld, mouldPerson } from '../src/visualizer/scenes/sign';

function open(name: string): Packed {
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', '..', 'live', 'sign', name)));
  return new Packed(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
}

test('Sign, the people: twelve in three finenesses, whole, lit by unit normals, none taller than who stood before the lens until now', function () {
  const p = open('people.bin.gz'), faces: number[] = [];
  for (const lod of ['near', 'mid', 'far']) for (let i = 0; i < PEOPLE; i++) {
    const at = p.places(lod + i + '.p'), n = p.numbers(lod + i + '.n'), idx = p.numbers(lod + i + '.i'), count = at.length / 3;
    assert.ok(at.every(isFinite), lod + i);
    assert.ok((idx as Uint16Array).every(function (k) { return k < count; }), lod + i + ': a face without a corner');
    let top = 0, low = 9;
    for (let k = 0; k < count; k++) {
      top = Math.max(top, at[k * 3 + 1]); low = Math.min(low, at[k * 3 + 1]);
      const l = Math.hypot(n[k * 4], n[k * 4 + 1], n[k * 4 + 2]) / 127;
      assert.ok(l > 0.97 && l < 1.03, lod + i + ': a normal of ' + l);
    }
    assert.ok(top > 1.68 && top < 1.87, lod + i + ' is ' + top.toFixed(2) + ' m tall');            // (the drawn ones' curls: 1.87)
    assert.ok(low > 0.7 && low < 1.0, lod + i + ' begins at ' + low.toFixed(2) + ' m');
    faces.push(idx.length / 3);
  }
  const sum = function (a: number[]): number { return a.reduce(function (x, y) { return x + y; }, 0); };
  const [a, b, c] = [0, 1, 2].map(function (k) { return sum(faces.slice(k * PEOPLE, (k + 1) * PEOPLE)) / PEOPLE; });
  assert.ok(a < 12000 && b < 2600 && c < 1300 && a > 3 * b && b > 1.7 * c, 'triangles a person: ' + [a, b, c].map(Math.round).join(', '));
});

test('Sign, the people: what moves them is shared out as a body is: heads by the head, each part of an arm where the shader bends it', function () {
  const p = open('people.bin.gz'), W = BODY.SHOULDER + 2 * BODY.HALF_ARM;
  for (const lod of ['near', 'mid', 'far']) for (let i = 0; i < PEOPLE; i++) {
    const at = p.places(lod + i + '.p'), w = p.numbers(lod + i + '.w'), q = p.numbers(lod + i + '.q');
    let hands = 0, heads = 0;
    for (let k = 0; k < at.length / 3; k++) {
      const x = Math.abs(at[k * 3]), y = at[k * 3 + 1], share = [0, 1, 2, 3].map(function (c) { return w[k * 4 + c] / 255; }), what = q[k * 4 + 3];
      assert.ok(share[0] + share[1] + share[2] + share[3] < 1.02, 'more than the whole of it');
      assert.ok(what >= 0 && what <= 3);
      if (share[3] > 0.99) { hands++; assert.ok(x > W - 0.05 && Math.abs(y - BODY.HIGH) < 0.2, lod + i + ': a hand at ' + x.toFixed(2) + ', ' + y.toFixed(2)); }
      if (share[0] > 0.99) { heads++; assert.ok(x < 0.3 && y > 1.2, lod + i + ': a head at ' + x.toFixed(2) + ', ' + y.toFixed(2)); }
      if (x > W + 0.05) assert.ok(share[3] > 0.5, lod + i + ': past the wrist and no hand');
      if (Math.hypot(q[k * 4], q[k * 4 + 1], q[k * 4 + 2]) > 200) assert.ok(share[3] > 0.3, 'only a hand closes');
    }
    assert.ok(hands > 40 && heads > 100, lod + i + ': ' + hands + ' of a hand, ' + heads + ' of a head');
  }
});

test('Sign, the crowd: a place\'s number is the same in the shader (whole numbers of 32 bits) as here, and every one of the twelve comes up', function () {
  const M = 0xffffffffn, u = function (x: number): bigint { return BigInt.asUintN(32, BigInt(x)); };
  const shader = function (x: number, z: number): number {
    let h = ((u(x) * 0x27d4eb2dn) & M) ^ ((u(z) * 0x165667b1n) & M);
    h = ((h ^ (h >> 15n)) * 0x85ebca6bn) & M; h ^= h >> 13n; h = (h * 0xc2b2ae35n) & M;
    return Number(h ^ (h >> 16n));
  };
  const n = new Array(PEOPLE).fill(0);
  for (let z = -60; z < 60; z++) for (let x = -60; x < 60; x++) { assert.equal(placeHash(x, z), shader(x, z), x + ', ' + z); n[whoStands(x, z)]++; }
  assert.ok(Math.min(...n) > 1000 && Math.max(...n) < 1400, n.join(', '));
  assert.match(fs.readFileSync('src/visualizer/scenes/sign.ts', 'utf8'), /0x27d4eb2du[\s\S]{0,60}0x165667b1u[\s\S]{0,60}15u[\s\S]{0,20}0x85ebca6bu[\s\S]{0,20}13u[\s\S]{0,20}0xc2b2ae35u[\s\S]{0,30}16u/);
});

test('Sign, the crowd: everyone in reach that the camera can see is drawn, once, from every place and way it looks, in the hand and under the grown sign', function () {
  const plain = function (): THREE.ShaderMaterial { return new THREE.ShaderMaterial(); }, CELL = 0.62;
  const cam = new THREE.PerspectiveCamera(62, 16 / 9, 0.05, 420), c = new THREE.Vector3(), v = new THREE.Vector3();
  for (const [lod, n, from, to] of [['near', 8, 0, 4.4], ['mid', 17, 4.4, 10], ['far', 24, 10, 16.5]] as Array<[Fineness, number, number, number]>) {
    const rows = new Rows(lod, n, new THREE.Vector4(0, 0, from, to), CELL, false, plain);
    for (let k = 0; k < 160; k++) {
      const w = [1, 30, 52][k % 3], fld = new THREE.Vector4(0.3 * (k % 5), 1.2 * (k % 2), -0.2, w), walk = new THREE.Vector2(-0.3 * (k % 7), 0.5 * (k % 4));
      c.set(3 * Math.sin(k * 2.1), 1.5 + 5 * ((k * 0.37) % 1) * (k % 4), 4 * Math.cos(k * 1.3));
      cam.position.set(fld.x + c.x / w, fld.y + c.y / w, fld.z + c.z / w);
      cam.rotation.set(-0.5 * ((k * 0.61) % 1), k * 0.7, 0.05, 'YXZ');
      cam.updateMatrixWorld(true);
      const fwd = v.set(0, 0, -1).applyQuaternion(cam.quaternion);
      rows.grid.x = Math.floor((c.x + fwd.x * n * 0.24 - walk.x) / CELL); rows.grid.y = Math.floor((c.z + fwd.z * n * 0.24 - walk.y) / CELL);
      rows.place(cam, c, walk, fld);
      const drawn = new Map<string, number>();
      rows.meshes.forEach(function (m, who) {
        const g = m.geometry as THREE.InstancedBufferGeometry, off = g.getAttribute('aOff');
        assert.ok(g.instanceCount < off.count, 'there is room for them all');
        for (let i = 0; i < g.instanceCount; i++) {
          const key = off.getX(i) + ' ' + off.getY(i);
          assert.ok(!drawn.has(key), 'one place, two people');
          drawn.set(key, who);
        }
      });
      for (let z = -n; z <= n; z++) for (let x = -n; x <= n; x++) {
        const px = (rows.grid.x + x + 0.5) * CELL + walk.x, pz = (rows.grid.y + z + 0.5) * CELL + walk.y, d = Math.hypot(px - c.x, 1.5 - c.y, pz - c.z);
        if (d < from || d > to) continue;
        // their head or their waist in the picture
        const seen = [1.7, 1.0].some(function (y) { v.set(fld.x + px / w, fld.y + y / w, fld.z + pz / w).project(cam); return v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1; });
        if (seen) assert.equal(drawn.get(x + ' ' + z), whoStands(rows.grid.x + x, rows.grid.y + z), lod + ', look ' + k + ': nobody at ' + x + ', ' + z);
      }
      assert.ok(drawn.size < (2 * n + 1) * (2 * n + 1) * 0.75, 'and those behind it are not: ' + drawn.size);
    }
  }
});

test('Sign, what is still modelled here: the far people and what the near ones hold: whole, unit normals, light', function () {
  for (const m of [mouldPerson(), mouldHeld()]) {
    assert.ok(m.pos.every(isFinite) && m.nor.every(isFinite), 'finite');
    assert.equal(m.pos.length, m.nor.length);
    assert.equal(m.part.length * 3, m.pos.length);
    assert.ok(m.idx.every(function (i) { return i >= 0 && i < m.part.length; }));
    for (let i = 0; i < m.nor.length; i += 3) assert.ok(Math.abs(Math.hypot(m.nor[i], m.nor[i + 1], m.nor[i + 2]) - 1) < 1e-6);
  }
  assert.ok(mouldPerson().idx.length / 3 < 80, 'thousands of them stand out there');
});

test('Sign, the totems: pole, thing and lamps end at one height, near and as they sink into the far crowd', function () {
  const all: string[] = [];
  new Sign().scene.traverse(function (o) { const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined; if (m && m.vertexShader) all.push(m.vertexShader); });
  /** What the shader with this in it says there, in metres, for who has gR.x, so far off. */
  const height = function (what: RegExp): (x: number, dist: number) => number {
    const said = Array.from(new Set(all.map(function (s) { const m = what.exec(s); return m ? m[1] : ''; }).filter(Boolean)));
    assert.equal(said.length, 1, what + ': ' + said.join(' | '));
    const f = new Function('gR', 'gDist', 'smoothstep', 'return ' + said[0] + ';');
    return function (x, dist) { return f({ x }, dist, function (a: number, b: number, v: number) { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); }); };
  };
  const tall = 3.35;                                                                            // (where the bare pole ends as it is modelled, mouldHeld())
  const pole = height(/float up = gBear > 1\.5 \? (.*?) : 0\.86/), thing = height(/vec3 F = toField\(P \* .* \+ onPole\((.*)\)\);/), lamps = height(/float top = (.*?), k = clamp/);
  for (const x of [0, 0.4, 1]) for (const dist of [12, 36, 41, 46]) {
    const h = pole(x, dist) * tall, got = [thing(x, dist), lamps(x, dist)];
    for (const v of got) assert.ok(Math.abs(v - h) < 0.02, dist + ' m off the pole ends at ' + h.toFixed(2) + ' m, the thing stands at ' + got[0].toFixed(2) + ', its lamps at ' + got[1].toFixed(2));
    if (dist < 37) assert.ok(h > 2.6 && h < 3.3); else if (dist > 45) assert.ok(h < 0.01, 'gone into the crowd');
  }
});

test('Sign, the big wheel: eighteen cabins, each hanging from a pin above it on the rim, whatever turns; its bulbs on its spokes; its foot on the ground', function () {
  const p = open('wheel.bin.gz'), at = p.places('wheel.p'), h = p.numbers('wheel.h'), cabins = p.numbers('cabins'), bulbs = p.numbers('bulbs');
  assert.equal(cabins.length / 5, 18);
  for (let i = 0; i < cabins.length; i += 5) {
    assert.ok(Math.abs(cabins[i] - cabins[i + 3]) < 0.5 && cabins[i + 4] > cabins[i + 1], 'it hangs');
    const r = Math.hypot(cabins[i + 3], cabins[i + 4]);
    assert.ok(r > 18.5 && r < 23.5, 'from the rim: ' + r.toFixed(1));
  }
  let foot = 0;
  for (let k = 0; k < at.length / 3; k++) {
    const what = h[k * 3 + 2], r = Math.hypot(at[k * 3], at[k * 3 + 1]);
    assert.ok(what === 0 || what === 1 || what === 2);
    if (what === 1) assert.ok(r < 21.8, 'what turns stays inside its rim: ' + r.toFixed(1));
    if (what === 0) foot = Math.min(foot, at[k * 3 + 1]);
  }
  assert.ok(foot < -24 && foot > -25.5, 'its hub is 25 m up, its foot at ' + foot.toFixed(1));
  assert.equal(bulbs.length / 3, 342);
  for (let i = 0; i < bulbs.length; i += 3) assert.ok(Math.hypot(bulbs[i], bulbs[i + 1]) < 21.5);
});
