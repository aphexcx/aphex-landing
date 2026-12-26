// The solid things of a scene's hint (Inset, hint-parts.ts), followed from frame to frame at 1920 x 1080 with their real shapes,
// through the made-up booth, the real decks, the real director and the hints' own mechanism: nothing of them is there, is
// elsewhere or is gone from one frame to the next. Not in a plain mix, not when the mix is taken back, not after a hot cue.
// And nothing of them stands on a letter of the scene under them, at 1920 x 1080 and at 1920 x 1200 (WORDS, hint-parts.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import * as THREE from 'three';
import { Director } from '../src/visualizer/director';
import { FADE, GROW, Hints } from '../src/visualizer/hints';
import { Hint, Scene, U } from '../src/visualizer/scene';
import { FAR, Inset, numbers, WORDS } from '../src/visualizer/scenes/hint-parts';
import { CLEAR, PASS } from '../src/visualizer/scenes/logo-tunnel/hint';
import { Packed } from '../src/visualizer/stock';
import { buildMap } from '../src/visualizer/story/map';
import { at, Booth, TRACK, track } from './booth';
import { SCENES } from './scenes';

const W = 1920;
let H = 1080;
function screen(high: number): void { H = high; U.uRes.value.set(W, H); }
screen(1080);

function open(file: string): Packed {
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', '..', 'live', file)));
  return new Packed(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
}
type Inner = { [part: string]: unknown };
/** The hints looked at, and what their scenes' files put into them. */
const FILLED: { [name: string]: (h: Inner) => void } = {
  'Logo Tunnel': function (h) { const p = open('logo-tunnel/beasts.bin.gz'), g = (h.swim as { mesh: THREE.Mesh }[])[0].mesh.geometry; p.into(g, 'whale'); g.setAttribute('aPart', new THREE.BufferAttribute(p.numbers('whale.a') as Uint16Array, 4, true)); },
  'Sign': function (h) { const p = open('sign/totems.bin.gz'); (h.totems as { thing: THREE.Mesh }[]).forEach(function (t, i) { p.into(t.thing.geometry, 't' + i); }); },
  'Cyber Fuji': function (h) {
    open('cyber-fuji/lava-1.bin.gz').into((h.stone as THREE.Mesh).geometry, 'near');
    (h.bough as THREE.Group).children.forEach(function (o) { const g = (o as THREE.Mesh).geometry; if (g.getAttribute('aAt')) open('cyber-fuji/cherry.bin.gz').into(g, 'twig'); });
  },
};
const HINTS = Object.keys(FILLED).map(function (name) {
  const hint = SCENES.filter(function (s) { return s.name === name; })[0].hint!;
  FILLED[name](hint as unknown as Inner);
  return { name, hint };
});

/** Some hundred points of a mesh in its own space, moved as its vertex shader moves them. */
type Points = (out: THREE.Vector3[]) => void;
interface Body { name: string; inset: Inset; mesh: THREE.Mesh; points: Points; at: THREE.Vector3[] }
function bodies(hint: Hint): Body[] {
  const out: Body[] = [];
  for (const [part, inset] of Object.entries(hint)) if (inset instanceof Inset) inset.scene.traverse(function (o) {
    const mesh = o as THREE.Mesh, g = mesh.geometry as THREE.InstancedBufferGeometry | undefined;
    if (!g) return;
    const u = (mesh.material as THREE.ShaderMaterial).uniforms, pos = g.getAttribute('position'), N = 160;
    let points: Points;
    if (u.uString) return;                                                     // (lamps: light, and they hang on what is followed)
    if (g.getAttribute('aRoot')) {
      const root = g.getAttribute('aRoot'), dir = g.getAttribute('aDir'), p = g.getAttribute('aP'), step = Math.floor(root.count / N);
      points = function (to) { to.forEach(function (v, i) { const k = i * step, L = p.getX(k); v.set(root.getX(k) + dir.getX(k) * L + u.uSwing.value.x * 9 * L, root.getY(k) + dir.getY(k) * L + u.uSwing.value.y * 9 * L, root.getZ(k) + dir.getZ(k) * L); }); };
    } else if (g.getAttribute('aAt')) {
      const a = g.getAttribute('aAt'), t = g.getAttribute('aTurn'), q = new THREE.Quaternion(), n = Math.min(g.instanceCount, a.count), step = Math.floor(pos.count * n / N);
      points = function (to) { to.forEach(function (v, i) { const k = i * step, j = Math.floor(k / pos.count), m = k % pos.count; v.fromBufferAttribute(pos, m).applyQuaternion(q.set(t.getX(j), t.getY(j), t.getZ(j), t.getW(j))).multiplyScalar(a.getW(j)); v.x += a.getX(j); v.y += a.getY(j); v.z += a.getZ(j); }); };
    } else {
      // (places all over its surface: a flat thing has only four corners)
      const idx = g.index!, faces = idx.count / 3, swims = u.uSwim, parts = g.getAttribute('aPart'), rnd = numbers(97), one = Array.from({ length: N }, function (_, i) { return [Math.floor((i + rnd()) * faces / N) * 3, rnd(), rnd()]; }), b = new THREE.Vector3(), c = new THREE.Vector3();
      points = function (to) { to.forEach(function (v, i) { const [f, p, q] = one[i], r = Math.sqrt(p); v.fromBufferAttribute(pos, idx.getX(f)).multiplyScalar(1 - r).addScaledVector(b.fromBufferAttribute(pos, idx.getX(f + 1)), r * (1 - q)).addScaledVector(c.fromBufferAttribute(pos, idx.getX(f + 2)), r * q); if (swims) { const s = 0.5 - v.z, k = idx.getX(f), out = parts!.getZ(k); if (out > 0) { const side = pos.getX(k) < 0 ? -1 : 1, an = side * (0.10 + 0.36 * Math.sin(swims.value * 0.5 - out * 0.9)) * out, x = v.x - side * 0.10, y = v.y + 0.03; v.x = side * 0.10 + Math.cos(an) * x - Math.sin(an) * y; v.y = -0.03 + Math.sin(an) * x + Math.cos(an) * y; } v.y += (0.008 + 0.075 * s * s) * Math.sin(swims.value - 3 * s) - 0.012 * Math.sin(swims.value); } }); };
    }
    out.push({ name: part + ' ' + out.length, inset, mesh, points, at: Array.from({ length: N }, function () { return new THREE.Vector3(); }) });
  });
  return out;
}

/** How far a place is from the nearest one that no letter reaches (WORDS), in heights of the picture: 0 where it is free itself. */
function among(x: number, y: number): number {
  const corner = function (side: number, low: number): number { return Math.hypot(Math.max(0, side - Math.abs(x)), Math.max(0, y - low)); };
  return Math.max(0, Math.min(WORDS.top - y, corner(WORDS.out, WORDS.low), corner(WORDS.side, WORDS.foot)));
}

/** One body in one frame: how solid it is, its share in the picture, the share that is in the picture and cut off by the edge of its inset, the most a point of it that is seen has moved (pixels), and how far it reaches in among the letters (heights of the picture). */
interface Look { solid: number; inside: number; cut: number; moved: number; onWord: number }

/** The page with a real hint: deck 1 leads, and deck 2 has the track whose scene hints. */
class Page extends Booth {
  scenes: Scene[];
  director: Director;
  hints = new Hints();
  all: Body[];
  looks: Look[][] = [];
  private was: { x: number; y: number; on: boolean }[][] = [];
  constructor(name: string, hint: Hint) {
    super({ 'A|nobody|167': 'horizon', 'B|nobody|167': name.toLowerCase().replace(/ /g, '') });
    this.scenes = ['Horizon', name, 'Black Hole', 'Lattice'].map(function (n): Scene {
      return { name: n, kind: 'both', scene: null as never, camera: null as never, bloom: 1, hint: n === name ? hint : undefined, enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
    });
    this.director = new Director(this.scenes, 0, 5);
    this.show = this.director;
    this.all = bodies(hint);
    assert.ok(this.all.length >= 2, name + ' has bodies');
  }
  frame(dt = 1 / 60): void {
    super.frame(dt);
    const d = this.director;
    d.update(this.a, this.lead);
    this.hints.update(this.a, this.decks.coming, this.decks.leaving, d, d.cur.frame.colors);
    const n = this.hints.now;
    this.looks.push(this.all.map((b, j) => {
      const part = (b.inset.lay.material as THREE.ShaderMaterial).uniforms, solid = n ? part.uSeen.value * n.seen : 0, r = part.uPart.value as THREE.Vector4, was = this.was[j];
      b.points(b.at);
      b.mesh.updateWorldMatrix(true, false);
      let inside = 0, cut = 0, moved = 0, onWord = 0;
      this.was[j] = b.at.map(function (v, i) {
        v.applyMatrix4(b.mesh.matrixWorld);
        const hx = v.x * FAR / -v.z, hy = v.y * FAR / -v.z, x = hx * H, y = hy * H;
        const here = Math.abs(x) < W / 2 && Math.abs(y) < H / 2, drawn = hx > r.x && hx < r.x + r.z && hy > r.y && hy < r.y + r.w, on = solid > 0.02 && here && drawn;
        if (solid > 0.02 && here && !drawn) cut++;
        if (on) { inside++; onWord = Math.max(onWord, among(hx, hy)); if (was && was[i].on) moved = Math.max(moved, Math.hypot(x - was[i].x, y - was[i].y)); }
        return { x, y, on };
      });
      return { solid, inside: inside / b.at.length, cut: cut / b.at.length, moved, onWord };
    }));
  }
  /** What was wrong between frame `from` and now: a body in the picture there or gone at once, a part of it cut off, or one step far longer than those beside it. */
  faults(from: number): string[] {
    const out: string[] = [];
    this.all.forEach((b, j) => {
      const l = this.looks.map(function (x) { return x[j]; });
      for (let i = Math.max(2, from); i < l.length; i++) {
        const more = (l[i].solid - l[i - 1].solid) * Math.max(l[i].inside, l[i - 1].inside), beside = Math.max(l[i - 1].moved, l[i - 2].moved, i + 1 < l.length ? l[i + 1].moved : 0);
        if (Math.abs(more) > 0.09) out.push(b.name + (more > 0 ? ' comes ' : ' goes ') + l[i - 1].solid.toFixed(2) + ' to ' + l[i].solid.toFixed(2) + ' in one frame, ' + l[i].inside.toFixed(2) + ' of it in the picture');
        if (l[i].cut > 0.03) out.push(b.name + ': ' + l[i].cut.toFixed(2) + ' of it is cut off by the edge of its inset');
        if (l[i].moved > 1.6 * beside + 1.5) out.push(b.name + ' moves ' + l[i].moved.toFixed(0) + ' pixels in one frame, ' + beside.toFixed(1) + ' beside it');
      }
    });
    return out;
  }
  most(from: number): number[] { return this.all.map((_, j) => Math.max(...this.looks.slice(from).map(function (l) { return l[j].moved; }))); }
}
const on = { playing: true, onAir: true };
/** Deck 1 leads from this beat of its track, at a tempo; what was drawn on the way there does not count. */
function led(name: string, hint: Hint, from: number, bpm = TRACK.bpm): Page {
  const p = new Page(name, hint), pitch = bpm / TRACK.bpm;
  p.load(1, track('A'), { playing: true, onAir: true, master: true, ms: at(from) - 9000 * pitch, pitch }); p.run(9); p.looks.length = 0;
  return p;
}
const DROP = buildMap(TRACK).chapters.filter(function (c) { return c.chapter === 'drop'; })[0].fromBeat;
const sec = function (beats: number, bpm: number): number { return beats * 60 / bpm; };

for (const { name, hint } of HINTS) {
  test('the bodies in the hint of ' + name + ': mixed in and mixed out again, none is there or gone in one frame', function () {
    const p = led(name, hint, 100);
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) }));
    p.beats(GROW + 24);
    const whole = p.looks[p.looks.length - 1].map(function (l) { return l.solid * l.inside; });
    assert.ok(whole.filter(function (x) { return x > 0.3; }).length >= 2, 'they are there: ' + whole.map(function (x) { return x.toFixed(2); }));
    p.set(1, { onAir: false });
    p.beats(40);
    assert.equal(p.director.cur.scene.name, name);
    p.load(1, track('C'), Object.assign({}, on, { ms: at(0) })); p.beats(12); p.set(2, { onAir: false });
    p.beats(FADE + 24);
    assert.equal(p.hints.now, null, 'and gone at the end');
    assert.deepEqual(p.faults(0).slice(0, 5), []);
  });
  test('the bodies in the hint of ' + name + ': the mix is taken back, at 120 and 128 beats a minute, whenever: nothing is left on the last frame', function () {
    for (const bpm of [120, 128]) for (const after of [6, 14, 16.5, 18, 19.5, 21]) {
      const p = led(name, hint, 100, bpm);
      p.load(2, track('B'), Object.assign({}, on, { ms: at(0), pitch: bpm / TRACK.bpm }));
      p.run(sec(GROW + after, bpm));
      const from = p.looks.length;
      p.set(2, { onAir: false }); p.run(sec(12, bpm));
      assert.equal(p.hints.now, null);
      assert.deepEqual(p.faults(from).slice(0, 5), [], bpm + ', ' + after + ' beats after it was whole');
    }
  });
  test('the bodies in the hint of ' + name + ': a hot cue on its own track while it is whole moves none of them further than plain play does', function () {
    for (const by of [16, -16, 5, -7, 2, -1]) for (const after of [8, 16.4, 18.6, 21]) {
      const p = led(name, hint, 100);
      p.load(2, track('B'), Object.assign({}, on, { ms: at(24) }));
      p.beats(GROW + 1);
      const from = p.looks.length;
      p.beats(after);
      const plain = p.most(from), cued = p.looks.length;
      p.set(2, { ms: p.on[2].ms + by * 60000 / TRACK.bpm }); p.beats(3);
      const then = p.most(cued);
      then.forEach(function (x, j) { assert.ok(x <= Math.max(3, 1.5 * plain[j]) , p.all[j].name + ' moves ' + x.toFixed(0) + ' pixels in one frame after a cue by ' + by + ' at ' + after + ' (plain: ' + plain[j].toFixed(1) + ')'); });
      assert.deepEqual(p.faults(cued).filter(function (f) { return !/moves/.test(f); }).slice(0, 5), [], 'by ' + by + ' at ' + after);
    }
  });
  for (const high of [1080, 1200]) test('nothing in the hint of ' + name + ' stands on a letter of the largest words: coming, whole, lingering and leaving, at 1920 by ' + high, function () {
    screen(high);
    const p = led(name, hint, 100), worst = p.all.map(function () { return { by: 0, when: '' }; }), look = function (when: string): void {
      p.looks.forEach(function (l, i) { l.forEach(function (b, j) { if (b.onWord > worst[j].by) worst[j] = { by: b.onWord, when: when + ', ' + (i / p.looks.length).toFixed(2) + ' of the way' }; }); });
      p.looks.length = 0;
    };
    p.load(2, track('B'), Object.assign({}, on, { ms: at(0) }));
    p.beats(104); look('coming');                                  // (as long as the whale takes for her whole way)
    p.set(1, { onAir: false }); p.beats(40); look('its scene is there');
    p.load(1, track('C'), Object.assign({}, on, { ms: at(0) })); p.beats(12); p.set(2, { onAir: false });
    p.beats(FADE + 24); look('leaving');
    p.load(2, track('B'), Object.assign({}, on, { master: true, ms: at(100) })); p.set(1, { onAir: false }); p.beats(40);
    p.load(1, track('C'), Object.assign({}, on, { ms: at(DROP - 20) })); p.beats(20); look('');
    p.beats(64); assert.ok(p.hints.now && p.hints.now.frame.side === 'leaving', 'after a hand-over on a drop it lingers while its deck is heard'); look('lingering');
    screen(1080);
    // (a sliver: a hundredth of the picture's height)
    assert.deepEqual(worst.map(function (w, j) { return p.all[j].name + ' by ' + w.by.toFixed(3) + ', ' + w.when; }).filter(function (_, j) { return worst[j].by > 0.01; }), []);
  });
}

test('the rib of Logo Tunnel\'s hoop passes over the ends of a wide word: it takes a seventh of a letter\'s light at the most, and nowhere for as long as a beat; Cyber Fuji\'s lake stays in its corner', function () {
  const hoop = (HINTS[0].hint as unknown as { uHoop: THREE.IUniform }).uHoop, lake = (HINTS[2].hint as unknown as { uLake: THREE.IUniform }).uLake, p = led('Logo Tunnel', HINTS[0].hint, 100), q = led('Cyber Fuji', HINTS[2].hint, 100);
  p.load(2, track('B'), Object.assign({}, on, { ms: at(0) })); p.beats(GROW + 1);
  let most = 0, longest = 0;
  const under = new Array(40).fill(0);
  for (let i = 0; i < 12 * 60 * 60 / TRACK.bpm; i++) {
    p.frame();
    const v = hoop.value as THREE.Vector2;
    under.forEach(function (n, k) {      // (its flat sides, from the middle of the picture to its edge; the rib is 0.13 of its size wide)
      const d = k / 40 * 0.5 * W / H / v.x - 1, dark = v.y > 0 && d > 0 && d < 0.13 ? 0.9 * v.y * (1 - CLEAR) : 0;
      most = Math.max(most, dark); under[k] = dark > 0.01 ? n + 1 : 0; longest = Math.max(longest, under[k] / 60 * TRACK.bpm / 60);
    });
  }
  assert.ok(most > 0.05 && most <= 1 / 7, 'it takes ' + most.toFixed(3) + ' of the light');
  assert.ok(longest > 0.1 && longest < 1, 'for ' + longest.toFixed(2) + ' beats');
  q.load(2, track('B'), Object.assign({}, on, { ms: at(0) }));
  screen(1200);
  q.beats(GROW + 24, function () { assert.ok(lake.value.x <= WORDS.low && lake.value.z <= -WORDS.side, 'the lake\'s far shore at ' + lake.value.x + ', and its end at ' + lake.value.z); });
  screen(1080);
});
