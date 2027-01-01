// The rig room (/live/rig/): what a press in the picture takes hold of. The room itself runs here with three.js's own
// controls and gets the events a mouse makes; only the canvas and the GPU are stand-ins. What is drawn at a pixel is worked
// out from the scene alone (look), not by the code that is tested.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Book } from '../src/rig/book';
import { Ceiling } from '../src/rig/ceiling';
import { Room, View } from '../src/rig/room';
import { Light } from '../src/rig/dmx';
import { defaultRig, Fixture, Rig, rigText } from '../src/rig/rig';

const WIDE = 1100, HIGH = 805;
const g = globalThis as unknown as { [name: string]: unknown };
/** How many words have been painted on signs. */
let words = 0;
const paper = new Proxy({}, {
  get: function (_, k) { return k === 'fillText' ? function () { words++; } : k === 'measureText' ? function (t: string) { return { width: t.length * 34 }; } : function () { /* drawn on nothing */ }; },
  set: function () { return true; },
});
const page = Object.assign(new EventTarget(), { createElement: function () { return { width: 0, height: 0, getContext: function () { return paper; } }; }, pointerLockElement: null });
let frame: () => void = function () { /* */ };
g.document = page;
g.window = { devicePixelRatio: 1 };
g.ResizeObserver = class { observe(): void { /* */ } };
g.requestAnimationFrame = function (f: () => void) { frame = f; };

class Canvas extends EventTarget {
  clientWidth = WIDE; clientHeight = HIGH; style = {}; ownerDocument = page;
  getRootNode(): unknown { return page; }
  getBoundingClientRect(): unknown { return { left: 0, top: 0, width: WIDE, height: HIGH }; }
  setPointerCapture(): void { /* */ }
  releasePointerCapture(): void { /* */ }
}
type At = { x: number; y: number };
/** Where one presses a light: the middle of its number, of its body, and two pixels beside its body, where one sees no light within six. */
type Places = { number?: At; body?: At; beside?: At };
type Seen = { id: string; what: 'number' | 'body' } | null;

/** A room as the page has it: it holds the rig, takes in what is dragged and draws again. */
class Trial {
  rig: Rig; picked: string | null = null; moved: string[] = [];
  readonly room: Room;
  readonly book = new Book();
  private canvas = new Canvas();
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private ray = new THREE.Raycaster();
  private eye: THREE.Matrix4 | null = null;
  private frame: () => void;
  constructor(private first: Rig, roof: Ceiling | null = null) {
    this.rig = JSON.parse(JSON.stringify(first)) as Rig;
    const gl = { setPixelRatio: function () { /* */ }, setSize: function () { /* */ }, render: (s: THREE.Scene, c: THREE.PerspectiveCamera) => { this.scene = s; this.camera = c; s.updateMatrixWorld(); c.updateMatrixWorld(); } };
    this.room = new Room(this.canvas as unknown as HTMLCanvasElement, {
      picked: (id) => { this.picked = id; },
      moved: (id, pose) => {
        this.moved.push(id);
        this.book.move(this.rig, id, pose);
        this.room.show(this.rig);
      },
      dropped: () => { this.book.drop(this.rig); },
    }, gl as unknown as THREE.WebGLRenderer);
    this.frame = frame; // the one this room has just asked for
    this.room.hang(roof);
    this.room.shine(new Map(), new Map([['c01', { r: 1, g: 0, b: 1 }]]));
    this.again();
  }
  /** How bright the room's own light is. */
  house(): number { return (this.scene.children.find(function (o) { return (o as THREE.HemisphereLight).isHemisphereLight; }) as THREE.HemisphereLight).intensity; }
  /** The meshes of the room itself, as three.js numbers them; and how wide the booth stands there. */
  shell(): number[] { const all: number[] = []; this.scene.traverse(function (o) { const m = o as THREE.Mesh; if (m.isMesh && /^(Ring|Cylinder)/.test(m.geometry.type) && (m.material as THREE.ShaderMaterial).lights) all.push(m.geometry.id); }); assert.equal(all.length, 3); return all; }
  wide(): number { let w = 0; this.scene.traverse(function (o) { const g = (o as THREE.Mesh).geometry as THREE.BoxGeometry | undefined; if (g && g.type === 'BoxGeometry' && Math.abs(g.parameters.width) > 1) w = g.parameters.width; }); return w; }
  /** The ceiling's first light: how strongly it glows, and its colour as it is seen from above. */
  overhead(): { glow: number; hue: number[] } {
    const g = (this.scene.children.find(function (o) { return o instanceof THREE.Points; }) as THREE.Points).geometry, hue = g.getAttribute('hue');
    return { glow: g.getAttribute('light').getW(0), hue: [hue.getX(0), hue.getY(0), hue.getZ(0)].map(function (v) { return Math.round(v * 100) / 100; }) };
  }
  /** The edges of the lights' numbers: each in its colour, '' for none. */
  edges(): string[] {
    return this.rig.fixtures.map((f) => {
      const number = this.scene.getObjectByName(f.id)!.children.find(function (o) { return o instanceof THREE.Sprite; })!, edge = number.children[0] as THREE.Sprite;
      return edge.visible ? edge.material.color.getStyle() : '';
    });
  }
  light(id: string): Fixture { return this.rig.fixtures.find(function (f) { return f.id === id; })!; }
  /** As it was at first, with this one picked. */
  again(pick: string | null = null): void {
    this.rig = JSON.parse(JSON.stringify(this.first)) as Rig;
    this.room.show(this.rig); this.room.pick(null); this.room.pick(pick);
    this.moved = [];
    if (this.eye) this.eye.decompose(this.camera.position, this.camera.quaternion, this.camera.scale);
    this.room.again(); this.frame();
  }
  /** Looks from here from now on: a press on nothing turns the view, and the next one starts from here again. */
  stay(): void { this.eye = this.camera.matrixWorld.clone(); }
  private send(type: string, p: At, buttons: number): void {
    const e = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { clientX: p.x, clientY: p.y, pageX: p.x, pageY: p.y, button: type === 'pointermove' ? -1 : 0, buttons, pointerId: 1, pointerType: 'mouse' });
    this.canvas.dispatchEvent(e);
    if (type !== 'pointerdown') page.dispatchEvent(Object.assign(new Event(type), { clientX: p.x, clientY: p.y, button: e.button, buttons, pointerId: 1, pointerType: 'mouse' }));
    this.frame();
  }
  press(a: At): void { this.send('pointermove', a, 0); this.send('pointerdown', a, 1); }
  pull(a: At): void { this.send('pointermove', a, 1); }
  /** Looks from there again. */
  from(view: View): void { this.room.look(view); this.room.again(); this.frame(); }
  /** As the page does it (main.ts, leave). */
  escape(): boolean { const was = this.book.giveUp(); if (!this.room.cancel()) return false; if (was) this.rig = was; this.room.show(this.rig); return true; }
  release(a: At): void { this.send('pointerup', a, 0); }
  /** Does one look from elsewhere than at stay()? */
  turned(): boolean { return this.camera.matrixWorld.elements.some((v, i) => Math.abs(v - this.eye!.elements[i]) > 1e-6); }
  drag(a: At, dx: number, dy: number): void {
    this.send('pointermove', a, 0); this.send('pointerdown', a, 1);
    for (let i = 1; i <= 3; i++) this.send('pointermove', { x: a.x + dx * i / 3, y: a.y + dy * i / 3 }, 1);
    this.send('pointerup', { x: a.x + dx, y: a.y + dy }, 0);
  }
  /** Where a place of the room is in the picture. */
  spot(v: THREE.Vector3): At { const q = v.clone().project(this.camera); return { x: (q.x + 1) / 2 * WIDE, y: (1 - q.y) / 2 * HIGH }; }
  /** The light one sees at this pixel: its number, which is drawn over everything, or its body, unless something stands before it. */
  look(p: At): Seen {
    this.ray.setFromCamera(new THREE.Vector2(p.x / WIDE * 2 - 1, 1 - p.y / HIGH * 2), this.camera);
    let best: { o: THREE.Object3D; rank: number; number: boolean } | null = null;
    for (const h of this.ray.intersectObjects(this.scene.children.filter(function (o) { return !(o as unknown as { isTransformControlsRoot?: boolean }).isTransformControlsRoot; }), true)) {
      const number = h.object instanceof THREE.Sprite, m = (h.object as THREE.Mesh).material as THREE.Material;
      if (!number && (!(h.object as THREE.Mesh).isMesh || !m.visible || m.transparent)) continue;
      const rank = number ? h.distance - 1e6 : h.distance;
      if (!best || rank < best.rank) best = { o: h.object, rank, number };
    }
    for (let o: THREE.Object3D | null = best && best.o; o; o = o.parent) if (this.rig.fixtures.some(function (f) { return f.id === o!.name; })) return { id: o.name, what: best!.number ? 'number' : 'body' };
    return null;
  }
  places(): Map<string, Places> {
    const out = new Map<string, Places>(), found: { [key: string]: At[] } = {};
    this.rig.fixtures.forEach((f) => {
      const c = this.spot(new THREE.Vector3(f.x, f.y + 0.05, f.z));
      for (let y = -46; y <= 24; y += 2) for (let x = -34; x <= 34; x += 3) {
        const p = { x: Math.round(c.x) + x, y: Math.round(c.y) + y }, s = p.x > 0 && p.y > 0 && p.x < WIDE && p.y < HIGH ? this.look(p) : null;
        if (s && s.id === f.id) (found[f.id + ' ' + s.what] = found[f.id + ' ' + s.what] || []).push(p);
      }
      const mid = function (all: At[] | undefined): At | undefined {
        if (!all || !all.length) return undefined;
        const m = { x: all.reduce(function (n, p) { return n + p.x; }, 0) / all.length, y: all.reduce(function (n, p) { return n + p.y; }, 0) / all.length };
        return all.reduce(function (a, b) { return Math.hypot(b.x - m.x, b.y - m.y) < Math.hypot(a.x - m.x, a.y - m.y) ? b : a; });
      };
      const body = mid(found[f.id + ' body']), sides: At[] = [];
      // From the middle of its body to each side: the second pixel past it.
      if (body) for (const [x, y] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { let k = 1; while (k < 30 && this.look({ x: body.x + k * x, y: body.y + k * y })) k++; sides.push({ x: body.x + (k + 1) * x, y: body.y + (k + 1) * y }); }
      const beside = sides.find((p) => !this.look(p) && [0, 1, 2, 3, 4, 5, 6, 7].every((n) => { const s = this.look({ x: p.x + 6 * Math.cos(n * Math.PI / 4), y: p.y + 6 * Math.sin(n * Math.PI / 4) }); return !s || s.id === f.id; }));
      out.set(f.id, { number: mid(found[f.id + ' number']), body, beside });
    });
    return out;
  }
}

function changed(how: (r: Rig) => void): Rig { const r = defaultRig(); how(r); return r; }
function put(r: Rig, id: string, x: number, z: number): void { Object.assign(r.fixtures.find(function (f) { return f.id === id; })!, { x, z }); }
/** A light of the ceiling every 35 cm, and one straight over every light of the stage, some of them right on it. */
function roofOver(r: Rig): Ceiling {
  const lights = r.fixtures.map(function (f, i) { return { x: f.x, y: i % 2 ? 3.9 : f.y + 0.15, z: f.z, zone: 'c01', guessed: false }; });
  for (let x = -5.6; x < 5.7; x += 0.35) for (let z = -5.6; z < 5.7; z += 0.35) if (Math.hypot(x, z) < 5.8) lights.push({ x, y: 3.9, z, zone: 'c01', guessed: false });
  return { zones: [{ id: 'c01', address: 317, x: 0, y: 3.9, z: 0 }], lights, unseen: 0 };
}
const RIGS: Array<[string, Rig, Ceiling?]> = [
  ['the rig a new room starts with', defaultRig()],
  ['lights close together', changed(function (r) { put(r, 'bar1', -2, 1); put(r, 'head1', -1.6, 1.05); put(r, 'bar2', -2, 1.3); put(r, 'head2', -2.35, 0.8); put(r, 'bar7', 2, 1); put(r, 'bar6', 2.3, 1.2); })],
  ['a ceiling full of lights over it', defaultRig(), roofOver(defaultRig())],
];
const VIEWS: Array<[string, View, number, number]> = [['Floor plan', 'top', 0, 0], ['Floor plan, turned', 'top', 150, -60], ['From above', 'above', 0, 0], ['From above, turned', 'above', -220, -40], ['From the crowd', 'crowd', 0, 0]];

/** Where one sees each light, by rig and view: the same in Move and in Turn. */
const known = new Map<string, Map<string, Places>>();
for (const [rigged, rig, roof] of RIGS) for (const [name, view, dx, dy] of VIEWS) for (const mode of ['translate', 'rotate'] as const) {
  test('a press takes the light one sees there, whichever is picked: ' + name + ', ' + (mode === 'rotate' ? 'Turn' : 'Move') + ', ' + rigged, function () {
    const t = new Trial(rig, roof);
    t.room.look(view); t.room.setMode(mode); t.again();
    if (dx) { t.drag({ x: WIDE / 2, y: HIGH - 40 }, dx, dy); assert.deepEqual([t.picked, t.moved], [null, []]); }
    t.stay();
    const key = JSON.stringify(rig) + name, places = known.get(key) || t.places(), wrong: string[] = [];
    known.set(key, places);
    let n = 0;
    for (const on of rig.fixtures) for (const f of rig.fixtures) for (const part of ['number', 'body', 'beside'] as const) {
      const p = places.get(f.id)![part];
      if (!p || on === f) continue;
      n++;
      t.again(on.id);
      t.drag(p, 30, 12);
      const others = t.rig.fixtures.filter(function (x, i) { return x.id !== f.id && JSON.stringify(x) !== JSON.stringify(rig.fixtures[i]); }).map(function (x) { return x.id; });
      if (t.picked !== f.id || others.length || !t.moved.length || t.moved.some(function (id) { return id !== f.id; })) wrong.push(on.id + ' picked, ' + f.id + ' pressed, ' + part + ': ' + (others.length ? others + ' moved' : t.picked + ' picked, nothing moved'));
    }
    assert.ok(n > (view === 'top' ? 400 : 250), n + ' presses');
    assert.deepEqual(wrong.slice(0, 5), [], wrong.length + ' of ' + n + ' presses took hold of another light');
  });
}

for (const [name, view] of VIEWS.filter(function (v) { return !v[2]; })) test('a light of the ceiling never takes a press: every one of them lands as in a room without a ceiling, ' + name, function () {
  const rig = defaultRig(), roof = roofOver(rig), under = new Trial(rig, roof), open = new Trial(rig);
  assert.ok(roof.lights.length > 800);
  let n = 0;
  const landed = [0, 0]; // on nothing, on something
  roof.lights.forEach(function (l, i) {
    if (i >= rig.fixtures.length && i % 7) return;
    for (const on of [null, 'bar2']) {
      const [a, b] = [under, open].map(function (t) {
        t.room.look(view); t.again(on);
        const p = t.spot(new THREE.Vector3(l.x, l.y, l.z));
        if (p.x < 0 || p.y < 0 || p.x > WIDE || p.y > HIGH) return null;
        t.drag(p, 25, 15);
        return { picked: t.picked, moved: t.moved, rig: t.rig };
      });
      if (!a) continue;
      n++; landed[a.picked === null ? 0 : 1]++;
      assert.deepEqual(a, b, 'ceiling light ' + i);
    }
  });
  assert.ok(n > 80 && landed[0] > 20 && landed[1] > 20, n + ' presses, ' + landed);
});

test('the handles of the light that is picked still do what they say, where no other light is', function () {
  const t = new Trial(changed(function (r) { r.fixtures = r.fixtures.filter(function (f) { return f.id === 'head3' || f.id === 'bar7'; }); put(r, 'head3', -1, 2); }));
  t.room.look('above'); t.again('head3');
  const from = t.light('head3'), at = new THREE.Vector3(from.x, from.y, from.z), size = t.spot(at).y - t.spot(at.clone().setY(1)).y; // pixels of a metre up
  const say = function (): number[] { const f = t.light('head3'); return [f.x, f.y, f.z, f.yaw].map(function (v) { return Math.round(v * 10) / 10; }); };
  const foot = t.spot(at);
  t.drag({ x: foot.x + size * 0.75, y: foot.y }, 60, 0);
  assert.ok(say()[0] > -0.6 && say()[1] === 0 && say()[2] === 2, 'the red arrow slides it sideways only: ' + say());
  let lifts = 0;
  for (let y = 0; y < 110; y += 3) { t.again('head3'); t.drag({ x: foot.x, y: foot.y - y }, 0, -20); if (say()[1] > 0) { lifts++; assert.deepEqual([say()[0], say()[2]], [-1, 2]); } }
  assert.ok(lifts >= 8, 'the green arrow lifts it, over its number: ' + lifts);
  t.room.look('top'); t.room.setMode('rotate'); t.again('head3');
  const top = t.spot(at);
  let turned = 0;
  for (let r = 40; r < 110 && !turned; r += 4) { t.again('head3'); t.drag({ x: top.x + r, y: top.y }, 0, 40); turned = Math.abs(say()[3] - from.yaw); assert.deepEqual(say().slice(0, 3), [-1, 0, 2]); }
  assert.ok(turned > 5, 'the ring turns it: ' + turned);
});

const GONE_OUT: Array<[string, Ceiling | null, number]> = [
  ['without a ceiling: at once, as ever', null, 2],
  ['under a ceiling: eight seconds later, so that a blackout is dark', roofOver(defaultRig()), 0.9],
];
for (const [what, roof, soon] of GONE_OUT) test('the room gets its own light again when the last light has gone out, ' + what, function () {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const t = new Trial(defaultRig(), roof), none = new Map(), red = new Map([['bar1', { sections: [{ r: 1, g: 0, b: 0 }], pan: null, tilt: null }]]);
    t.room.shine(red, none); assert.equal(t.house(), 0.9);
    t.room.shine(none, none); assert.equal(t.house(), soon);
    mock.timers.tick(7900); assert.equal(t.house(), soon);
    mock.timers.tick(200); assert.equal(t.house(), 2);
    // Lit again within that time, it stays low; and a ceiling that is hidden holds nothing up.
    t.room.shine(red, none); t.room.shine(none, none); mock.timers.tick(4000);
    t.room.shine(red, none); mock.timers.tick(5000); assert.equal(t.house(), 0.9);
    t.room.shine(none, none); t.room.hang(null); t.room.shine(none, none); assert.equal(t.house(), 2);
  } finally { mock.timers.reset(); }
});

test('seen from above, a weak light of the ceiling has the colour of a strong one, and an unlit one has none', function () {
  const roof = roofOver(defaultRig()), t = new Trial(defaultRig(), roof), zone = roof.lights[0].zone!;
  const at = function (k: number): { glow: number; hue: number[] } { t.room.shine(new Map(), new Map([[zone, { r: 0.25 * k, g: 0, b: k }]])); return t.overhead(); };
  const strong = at(1), weak = at(10 / 255), off = at(0);
  assert.deepEqual(strong, { glow: 1, hue: [0.53, 0, 1] });
  assert.deepEqual(weak.hue, strong.hue);
  assert.ok(weak.glow > 0.2 && weak.glow < 0.25, 'and glows less: ' + weak.glow);
  assert.deepEqual(off, { glow: 0, hue: [0, 0, 0] });
});

test('a drag of the booth builds the booth again and not the room, whose fine meshes would make it stutter', function () {
  const t = new Trial(defaultRig()), was = t.shell();
  t.rig.booth.x += 0.4; t.rig.booth.width += 0.5; t.room.show(t.rig);
  assert.deepEqual(t.shell(), was);
  assert.ok(Math.abs(t.wide() - t.rig.booth.width) < 1e-6);
  t.rig.room.radius += 1; t.room.show(t.rig);
  assert.ok(t.shell().every(function (id) { return was.indexOf(id) < 0; }), 'another room is built');
});

test('a light\'s number has an edge in the light\'s colour, and no word is painted again for it, forty times a second', function () {
  const t = new Trial(defaultRig()), all = function (r: number, b: number): Map<string, Light> { return new Map(t.rig.fixtures.map(function (f): [string, Light] { return [f.id, { sections: [{ r, g: 0, b }], pan: null, tilt: null }]; })); };
  assert.ok(t.edges().every(function (e) { return e === ''; }), 'dark: no edge');
  const before = words;
  for (let i = 1; i <= 40; i++) t.room.shine(all(i / 40, 1), new Map());
  assert.equal(words, before);
  assert.deepEqual(new Set(t.edges()), new Set(['rgb(255,0,255)']));
  t.room.shine(all(1, 0), new Map());
  assert.deepEqual(new Set(t.edges()), new Set(['rgb(255,0,0)']), 'at once, and nothing in between');
  t.room.shine(new Map(), new Map());
  assert.ok(t.edges().every(function (e) { return e === ''; }));
});

/** Drags that are given up: what is dragged, from which view, how (by its number, its body or a handle), after what was dragged before it, and where to. */
const UP = 1.5;
const GIVEN_UP: Array<[string, string, View, 'number' | 'body' | 'arrow' | 'ring', number, number, number]> = [
  // id, height, view, by, and how far
  ['a head raised to 1.5 m, From the Crowd, by its number, upward (the read\'s own)', 'head3', 'crowd', 'number', UP, 0, -60],
  ['the same, sideways and down', 'head3', 'crowd', 'number', UP, 40, 70],
  ['a head on the floor, From the Crowd, by its number', 'head5', 'crowd', 'number', 0, 60, 20],
  ['a bar, Floor Plan, by its number', 'bar2', 'top', 'number', 0, 90, 120],
  ['a bar, Floor Plan, by its body', 'bar6', 'top', 'body', 0, -80, 60],
  ['a head raised, From Above, by its body', 'head2', 'above', 'body', UP, 70, 50],
  ['the big bar, From Above, by its number', 'bigbar1', 'above', 'number', 2.5, 50, 80],
  ['a head, From Above, lifted by the green arrow', 'head3', 'above', 'arrow', 0, 0, -50],
  ['a bar, Floor Plan, turned by a ring', 'bar3', 'top', 'ring', 0, 0, 50],
  ['a head, From Above, turned by a ring', 'head6', 'above', 'ring', 0, 10, 50],
  ['the booth, Floor Plan', 'booth', 'top', 'body', 0, 60, 70],
  ['the booth, From Above', 'booth', 'above', 'body', 0, -60, 60],
  ['the booth, turned', 'booth', 'top', 'ring', 0, 0, 60],
  ['the crowd, Floor Plan', 'audience', 'top', 'body', 0, 70, 40],
  ['the crowd, From Above', 'audience', 'above', 'body', 0, -70, 40],
];
for (const [what, id, view, by, y, dx, dy] of GIVEN_UP) test('Escape in a drag puts the whole rig back as it was when it began: ' + what, function () {
  const t = new Trial(changed(function (r) { const f = r.fixtures.find(function (x) { return x.id === id; }); if (f) f.y = y; }));
  t.room.look(view);
  // Something else was dragged before, so that every handle has a start of its own to remember
  t.again('bar7'); t.drag(t.spot(new THREE.Vector3(t.light('bar7').x, 0.05, t.light('bar7').z)), 20, 10);
  const f = t.light(id), o = f || (id === 'booth' ? { ...t.rig.booth, y: 0.6 } : { ...t.rig.audience, y: 0 }), c = t.spot(new THREE.Vector3(o.x, o.y + 0.05, o.z)), was = rigText(t.rig);
  // Every place around it where this way of dragging begins; at each: drag, Escape, go on with the button down, let go
  let moved = 0, tried = 0;
  t.room.setMode(by === 'ring' ? 'rotate' : 'translate');
  for (let v = -110; v <= 110; v += by === 'body' ? 2 : 5) for (let h = -110; h <= 110; h += by === 'ring' || by === 'arrow' ? 5 : by === 'body' ? 2 : 3) {
    const at = { x: Math.round(c.x) + h, y: Math.round(c.y) + v }, s = t.look(at);
    if (f ? by === 'number' || by === 'body' ? !(s && s.id === id && s.what === by) : !!s : !!s || Math.hypot(h, v) > (by === 'ring' ? 90 : 14)) continue;
    if (by === 'arrow' && Math.abs(h) > 8) continue;
    t.room.pick(id); t.press(at);
    t.pull({ x: at.x + dx / 2, y: at.y + dy / 2 }); t.pull({ x: at.x + dx, y: at.y + dy });
    if (t.picked === id) { tried++; if (rigText(t.rig) !== was) moved++; }
    if (t.escape()) { assert.equal(rigText(t.rig), was); t.pull({ x: at.x + dx + 40, y: at.y + dy + 40 }); }
    t.release({ x: at.x + dx, y: at.y + dy });
    assert.equal(rigText(t.rig), was, 'and once the button is up');
    t.from(view);
  }
  assert.ok(tried > 5, tried + ' tried');
  if (id !== 'head3' || view !== 'crowd') assert.ok(moved > 2, moved + ' of ' + tried + ' were on their way');
});

test('a light that is pressed where the floor at its height is not in the picture is picked and stays: it does not go where the last drag began', function () {
  for (const y of [0, 1.5, 1.65, 2, 3]) for (const dy of [-60, 60, 150]) {
    const t = new Trial(changed(function (r) { r.fixtures.find(function (x) { return x.id === 'head3'; })!.y = y; }));
    t.room.look('crowd'); t.again('bar7');
    const f = t.light('head3'), c = t.spot(new THREE.Vector3(f.x, f.y + 0.29, f.z));
    t.stay(); t.drag({ x: c.x, y: c.y - 14 }, 0, dy);
    const n = t.light('head3');
    assert.equal(t.picked, 'head3', 'at ' + y);
    assert.equal(n.y, y, 'a drag by the number never lifts nor drops: at ' + y + ', ' + dy);
    assert.ok(t.moved.length || !t.turned(), 'and the view does not turn under it');
  }
});
