// The Shadertoy kit: the description becomes the right passes.
// Run with `npm test` (esbuild bundles this for node, then node --test runs it).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { Frame } from '../src/visualizer/scene';
import {
  ShadertoyScene, ShadertoyDesc, PassDesc, KitRenderer, innerSize, fillSound, displayToPage,
} from '../src/visualizer/scenes/shadertoy-kit';

// ---- fakes ----

type Target = THREE.WebGLRenderTarget;
interface Draw { pass: string; target: Target; face: number; channels: Array<THREE.Texture | null>; frame: number; time: number }
interface Clear { target: Target; face: number }
interface Mips { target: Target; face: number }

class FakeRenderer implements KitRenderer {
  autoClear = true;
  draws: Draw[] = [];
  clears: Clear[] = [];
  compiled = 0;
  exts: Set<string>;
  broken = new Set<string>(); // pass ids whose program does not link
  compileThrows = '';          // a pass id whose compile throws (three's include resolver does)
  mips: Mips[] = [];
  private target: Target | null = null;
  private face = 0;
  constructor(private kit: () => ShadertoyScene, exts: string[] = []) { this.exts = new Set(exts); }
  extensions = { has: (n: string): boolean => this.exts.has(n) };
  domElement = new EventTarget(); // the canvas: it fires webglcontextrestored
  properties = {
    get: (o: object): unknown => {
      const p = this.kit().passes.filter(function (x) { return x.material === o; })[0];
      return p && this.broken.has(p.id) ? { currentProgram: { diagnostics: { runnable: false } } } : {};
    },
  };
  setRenderTarget(t: Target | null, face = 0): void { this.target = t; this.face = face; }
  setClearColor(): void { /* */ }
  clear(): void { this.clears.push({ target: this.target as Target, face: this.face }); }
  compile(scene: THREE.Object3D): unknown {
    const p = this.kit().passes.filter(function (x) { return x.scene === scene; })[0];
    if (p && p.id === this.compileThrows) throw new Error('Can not resolve #include <missing>');
    this.compiled++;
    return null;
  }
  render(scene: THREE.Object3D): void {
    if (scene.children.length === 0) { this.mips.push({ target: this.target as Target, face: this.face }); return; }
    const mat = (scene.children[0] as THREE.Mesh).material as THREE.RawShaderMaterial;
    const p = this.kit().passes.filter(function (x) { return x.material === mat; })[0];
    assert.ok(p, 'render of a scene that is not a kit pass');
    const u = mat.uniforms;
    this.draws.push({
      pass: p.id, target: this.target as Target, face: this.face,
      channels: [0, 1, 2, 3].map(function (i) { return u['iChannel' + i].value as THREE.Texture | null; }),
      frame: u.iFrame.value as number, time: u.iTime.value as number,
    });
  }
}

function audio(o: Partial<AudioFrame> = {}): AudioFrame {
  return Object.assign({
    time: 0, dt: 1 / 60, bpm: 120, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0, beat: 0, kick: 0,
    bass: 0, mid: 0, high: 0, level: 0, intensity: 1, dropFlash: 0, micState: 'live', hasSignal: true, locked: true,
    confidence: 1, breakdown: false, onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false,
  }, o) as AudioFrame;
}
function frame(t: number, travel = t * 2, o: Partial<AudioFrame> = {}): Frame {
  return {
    audio: audio(Object.assign({ time: t }, o)), t, beats: t * 2, travel, dt: 1 / 60,
    colors: { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.5, 0.5, 0.5), c: new THREE.Color(0.1, 0.1, 0.1) }, variant: 0,
  };
}
const SRC = 'void mainImage(out vec4 c, in vec2 f) { c = vec4(1.0); }';
const CUBE_SRC = 'void mainCubemap(out vec4 c, in vec2 f, in vec3 ro, in vec3 rd) { c = vec4(rd, 1.0); }';
function desc(passes: PassDesc[], o: Partial<ShadertoyDesc> = {}): ShadertoyDesc {
  return Object.assign({ name: 'Test', kind: 'both', bloom: 0.5, passes }, o) as ShadertoyDesc;
}
function make(d: ShadertoyDesc, exts: string[] = []): { kit: ShadertoyScene; gl: FakeRenderer } {
  let kit: ShadertoyScene | null = null;
  const gl = new FakeRenderer(function () { return kit as ShadertoyScene; }, exts);
  kit = new ShadertoyScene(d, function () { return gl; });
  kit.resize(800, 450);
  kit.enter();
  return { kit, gl };
}
function texOf(kit: ShadertoyScene, id: string, i: number): THREE.Texture {
  return kit.passes.filter(function (p) { return p.id === id; })[0].targets[i].texture;
}
function quiet<T>(fn: () => T): T {
  const e = console.error, w = console.warn;
  console.error = function () { /* */ }; console.warn = function () { /* */ };
  try { return fn(); } finally { console.error = e; console.warn = w; }
}

// Every pass of Shadertoy, described out of order, each reading something.
const ALL: PassDesc[] = [
  { id: 'image', glsl: SRC, channels: { 0: { source: 'cube' }, 1: { source: 'A' }, 2: { source: 'D' }, 3: { source: 'sound' } } },
  { id: 'cube', glsl: CUBE_SRC, channels: { 0: { source: 'cube' }, 1: { source: 'D' } } },
  { id: 'D', glsl: SRC, channels: { 0: { source: 'C' } } },
  { id: 'C', glsl: SRC, channels: { 0: { source: 'D' }, 1: { source: 'A' } } },
  { id: 'B', glsl: SRC, channels: { 0: { source: 'B' }, 1: { source: 'A' } } },
  { id: 'A', glsl: SRC, channels: { 0: { source: 'A' }, 1: { source: 'B' }, 2: { source: 'logo' }, 3: { source: 'rgba-noise-medium' } } },
];

// ---- the class: the description becomes the right passes ----

test('passes run in Shadertoy order: A, B, C, D, the six cube faces, then Image', function () {
  const { kit, gl } = make(desc(ALL));
  kit.update(frame(0));
  assert.deepEqual(gl.draws.map(function (d) { return d.pass + (d.pass === 'cube' ? d.face : ''); }),
    ['A', 'B', 'C', 'D', 'cube0', 'cube1', 'cube2', 'cube3', 'cube4', 'cube5', 'image']);
});

test('a pass that reads itself gets two targets; every other pass gets one', function () {
  const { kit } = make(desc(ALL));
  const n: Record<string, number> = {};
  kit.passes.forEach(function (p) { n[p.id] = p.targets.length; });
  assert.deepEqual(n, { A: 2, B: 2, C: 1, D: 1, cube: 2, image: 1 });
});

// reader, channel, source, which of the source's outputs it must see
const READS: Array<[string, number, string, 'this frame' | 'last frame']> = [
  ['A', 0, 'A', 'last frame'],     // itself
  ['A', 1, 'B', 'last frame'],     // a later pass
  ['B', 0, 'B', 'last frame'],
  ['B', 1, 'A', 'this frame'],     // an earlier pass
  ['C', 0, 'D', 'last frame'],
  ['C', 1, 'A', 'this frame'],
  ['D', 0, 'C', 'this frame'],
  ['cube', 0, 'cube', 'last frame'],
  ['cube', 1, 'D', 'this frame'],
  ['image', 0, 'cube', 'this frame'],
  ['image', 1, 'A', 'this frame'],
  ['image', 2, 'D', 'this frame'],
];
test('each channel reads this frame\'s or last frame\'s picture, as Shadertoy', function () {
  const { kit, gl } = make(desc(ALL));
  for (let i = 0; i < 4; i++) kit.update(frame(i / 60));
  // what each pass wrote, frame by frame
  const wrote: Record<string, THREE.Texture[]> = {};
  gl.draws.forEach(function (d) {
    if (d.face > 0) return;
    (wrote[d.pass] = wrote[d.pass] || [])[d.frame] = d.target.texture;
  });
  READS.forEach(function (r) {
    const [reader, ch, src, when] = r;
    for (let fr = 1; fr < 4; fr++) {
      const draw = gl.draws.filter(function (d) { return d.pass === reader && d.frame === fr && d.face === 0; })[0];
      const want = wrote[src][when === 'this frame' ? fr : fr - 1];
      assert.equal(draw.channels[ch], want, reader + ' channel ' + ch + ' on frame ' + fr + ' must read ' + src + ' from ' + when);
    }
  });
});

test('feedback targets swap every frame; single targets stay put', function () {
  const { kit, gl } = make(desc(ALL));
  for (let i = 0; i < 4; i++) kit.update(frame(i / 60));
  const writes = function (id: string): THREE.Texture[] {
    return gl.draws.filter(function (d) { return d.pass === id && d.face === 0; }).map(function (d) { return d.target.texture; });
  };
  ['A', 'B', 'cube'].forEach(function (id) {
    const a = texOf(kit, id, 0), b = texOf(kit, id, 1);
    assert.deepEqual(writes(id), [b, a, b, a], id + ' alternates');
  });
  ['C', 'D', 'image'].forEach(function (id) {
    const a = texOf(kit, id, 0);
    assert.deepEqual(writes(id), [a, a, a, a], id + ' writes one target');
  });
});

test('entering the scene clears every target (all six cube faces) and restarts iFrame at 0', function () {
  const { kit, gl } = make(desc(ALL));
  for (let i = 0; i < 3; i++) kit.update(frame(i / 60));
  assert.deepEqual(gl.draws.filter(function (d) { return d.pass === 'image'; }).map(function (d) { return d.frame; }), [0, 1, 2]);
  const clearsAtStart = gl.clears.length;
  assert.equal(clearsAtStart, 2 + 2 + 1 + 1 + 1 + 2 * 6, 'the first frame after enter clears every target once');
  kit.update(frame(3 / 60));
  assert.equal(gl.clears.length, clearsAtStart, 'no clear on later frames');
  gl.draws = [];
  kit.enter();
  kit.update(frame(0));
  assert.equal(gl.clears.length, 2 * clearsAtStart, 'enter clears again');
  assert.deepEqual(gl.draws.filter(function (d) { return d.pass === 'image'; }).map(function (d) { return d.frame; }), [0]);
  const cleared = new Set(gl.clears.map(function (c) { return c.target.texture; }));
  kit.passes.forEach(function (p) { p.targets.forEach(function (t) { assert.ok(cleared.has(t.texture), p.id + ' target cleared'); }); });
});

// page size, scale, cap -> inner size
const SIZES: Array<[number, number, number, number, number, number]> = [
  [1920, 1080, 1, 1920 * 1080, 1920, 1080],
  [2880, 1620, 1, 1920 * 1080, 1920, 1080],
  [1920, 1080, 0.5, 1920 * 1080, 960, 540],
  [1920, 1080, 1, 960 * 540, 960, 540],
  [1000, 1000, 1, 250000, 500, 500],
  [3, 2, 0.1, 1920 * 1080, 1, 1],
];
test('inner size: page size times scale, shrunk to the pixel cap', function () {
  SIZES.forEach(function (s) {
    assert.deepEqual(innerSize(s[0], s[1], s[2], s[3]), [s[4], s[5]], s.join(' '));
  });
});

test('resize: a new inner size resizes the screen targets and clears them; the same size changes nothing', function () {
  const { kit, gl } = make(desc(ALL, { scale: 0.5 }));
  kit.update(frame(0));
  const n = gl.clears.length;
  kit.resize(799, 449); // the same inner size (400x225) once the 0.5 scale rounds
  kit.update(frame(1 / 60));
  assert.equal(gl.clears.length, n, 'same inner size: no clear');
  kit.resize(1280, 720);
  kit.update(frame(2 / 60));
  assert.equal(gl.clears.length, 2 * n, 'new size: every target cleared');
  kit.passes.forEach(function (p) {
    const want = p.id === 'cube' ? [1024, 1024] : [640, 360];
    p.targets.forEach(function (t) { assert.deepEqual([t.width, t.height], want, p.id); });
    assert.deepEqual(p.material.uniforms.iResolution.value.toArray(), want.concat(1), p.id + ' iResolution');
  });
  const last = gl.draws.filter(function (d) { return d.pass === 'image'; }).pop() as Draw;
  assert.equal(last.frame, 0, 'iFrame restarts after a resize');
});

// readers' samplers -> the one target's filter and wrap
const SAMPLERS: Array<[string, Array<{ filter?: 'nearest' | 'linear' | 'mipmap'; wrap?: 'clamp' | 'repeat' }>, number, number, boolean]> = [
  ['one linear reader', [{}], THREE.LinearFilter, THREE.ClampToEdgeWrapping, false],
  ['one nearest reader', [{ filter: 'nearest' }], THREE.NearestFilter, THREE.ClampToEdgeWrapping, false],
  ['nearest and linear', [{ filter: 'nearest' }, { filter: 'linear' }], THREE.LinearFilter, THREE.ClampToEdgeWrapping, false],
  ['linear and mipmap', [{ filter: 'linear' }, { filter: 'mipmap', wrap: 'repeat' }], THREE.LinearMipmapLinearFilter, THREE.RepeatWrapping, true],
];
test('one target, several readers: the most forgiving filter and wrap win', function () {
  SAMPLERS.forEach(function (row) {
    const [what, readers, min, wrap, mips] = row;
    const ch: PassDesc['channels'] = {};
    readers.forEach(function (r, i) { (ch as Record<number, unknown>)[i] = Object.assign({ source: 'A' }, r); });
    const { kit } = quiet(function () { return make(desc([{ id: 'A', glsl: SRC }, { id: 'image', glsl: SRC, channels: ch }])); });
    const t = texOf(kit, 'A', 0);
    assert.deepEqual([t.minFilter, t.wrapS, t.generateMipmaps], [min, wrap, mips], what);
  });
});

test('float: full where asked and the device has it, else half; half by default', function () {
  const d = desc([{ id: 'A', glsl: SRC, float: 'full' }, { id: 'B', glsl: SRC }, { id: 'image', glsl: SRC, channels: { 0: { source: 'A' }, 1: { source: 'B' } } }]);
  const full = make(d, ['EXT_color_buffer_float', 'OES_texture_float_linear']).kit;
  assert.equal(texOf(full, 'A', 0).type, THREE.FloatType);
  assert.equal(texOf(full, 'B', 0).type, THREE.HalfFloatType);
  const none = make(d, ['EXT_color_buffer_float']).kit;
  assert.equal(texOf(none, 'A', 0).type, THREE.HalfFloatType, 'a linear reader needs OES_texture_float_linear');
  const nearest = desc([{ id: 'A', glsl: SRC, float: 'full', channels: { 0: { source: 'A', filter: 'nearest' } } },
    { id: 'image', glsl: SRC, channels: { 0: { source: 'A', filter: 'nearest' } } }]);
  assert.equal(texOf(make(nearest, ['EXT_color_buffer_float']).kit, 'A', 0).type, THREE.FloatType, 'nearest readers need only EXT_color_buffer_float');
  assert.equal(texOf(make(nearest, []).kit, 'A', 0).type, THREE.HalfFloatType);
});

test('iTime per pass: seconds since entry, or travel turned into seconds; both restart on entry', function () {
  const { kit, gl } = make(desc([
    { id: 'A', glsl: SRC, time: 'seconds' },
    { id: 'image', glsl: SRC, channels: { 0: { source: 'A' } } },
  ], { time: 'travel' }));
  // 120 BPM: one beat of travel = 0.5 s; travel moves at half speed here (a breakdown)
  kit.update(frame(0, 100));
  kit.update(frame(1, 101));
  kit.update(frame(2, 102));
  const t = function (id: string): number[] { return gl.draws.filter(function (d) { return d.pass === id; }).map(function (d) { return d.time; }); };
  assert.deepEqual(t('A'), [0, 1, 2]);
  assert.deepEqual(t('image'), [0, 0.5, 1]);
  kit.enter();
  kit.update(frame(0, 4095.5));
  kit.update(frame(1, 0.5)); // the director wraps travel at 4096: never a jump back
  assert.deepEqual(t('image').slice(3), [0, 0]);
});

test('a pass that fails to link is reported once with its name, and update throws so the page drops the scene', function () {
  const { kit, gl } = make(desc(ALL));
  gl.broken.add('C');
  const logged: string[] = [];
  const e = console.error;
  console.error = function (m: string) { logged.push(String(m)); };
  try {
    assert.throws(function () { kit.update(frame(0)); }, /pass C failed to compile/);
    assert.throws(function () { kit.update(frame(1 / 60)); }, /pass C failed to compile/);
  } finally { console.error = e; }
  assert.equal(logged.filter(function (m) { return /pass C/.test(m); }).length, 1);
});

// After a lost WebGL context is restored every stored picture is empty: the scene starts over as on enter,
// so a port that seeds its state at iFrame == 0 seeds again (lane P's PR 10 keeps the page running through it)
test('a restored WebGL context starts the scene over: every target cleared, iFrame from 0', function () {
  const { kit, gl } = make(desc(ALL));
  for (let i = 0; i < 3; i++) kit.update(frame(i / 60));
  const clears = gl.clears.length;
  gl.domElement.dispatchEvent(new Event('webglcontextrestored'));
  gl.draws = [];
  kit.update(frame(3 / 60));
  assert.equal(gl.clears.length, 2 * clears, 'every target cleared once more');
  assert.deepEqual(gl.draws.filter(function (d) { return d.pass === 'image'; }).map(function (d) { return d.frame; }), [0]);
  kit.update(frame(4 / 60));
  assert.equal(gl.clears.length, 2 * clears, 'and only once');
});

test('every pass is compiled once, at the first resize', function () {
  const { kit, gl } = make(desc(ALL));
  assert.equal(gl.compiled, ALL.length + 1); // the passes and the quad that shows the picture
  kit.resize(1280, 720);
  assert.equal(gl.compiled, ALL.length + 1);
});

// a description that cannot run -> the error when the scene is built
const BAD: Array<[string, PassDesc[], RegExp]> = [
  ['no image pass', [{ id: 'A', glsl: SRC }], /no image pass/],
  ['two passes, one id', [{ id: 'A', glsl: SRC }, { id: 'A', glsl: SRC }, { id: 'image', glsl: SRC }], /two passes named A/],
  ['reads a pass not described', [{ id: 'image', glsl: SRC, channels: { 0: { source: 'B' } } }], /reads B/],
  ['reads the image pass', [{ id: 'A', glsl: SRC, channels: { 0: { source: 'image' } } }, { id: 'image', glsl: SRC }], /reads image/],
  ['channel 4', [{ id: 'image', glsl: SRC, channels: { 4: { source: 'sound' } } as PassDesc['channels'] }], /channel 4/],
];
test('a description that cannot run throws when the scene is built', function () {
  BAD.forEach(function (row) {
    assert.throws(function () { new ShadertoyScene(desc(row[1]), function () { return null; }); }, row[2], row[0]);
  });
});

// GLSL_COMMON's names (scene.ts) that a Shadertoy shader may well define itself
const PAGE_NAMES = ['PI', 'TAU', 'rot', 'hash11', 'hash21', 'pal', 'logo', 'journey', 'uTime', 'uBeats', 'uTravel', 'uBeat',
  'uKick', 'uBar', 'uBass', 'uMid', 'uHigh', 'uInt', 'uDrop', 'uVar', 'uRes', 'uColA', 'uColB', 'uColC', 'uLogo', 'uSdf', 'main'];
test('the kit\'s header gives the page\'s values only under aphex names, so a shader\'s own names never clash', function () {
  const kit = new ShadertoyScene(desc([{ id: 'A', glsl: '//PORT' }, { id: 'cube', glsl: '//PORT' }, { id: 'image', glsl: '//PORT' }]), function () { return null; });
  kit.passes.forEach(function (p) {
    const head = p.material.fragmentShader.split('//PORT')[0].replace(/\/\/.*$/gm, ''); // code, not comments
    PAGE_NAMES.forEach(function (n) {
      assert.ok(!new RegExp('\\b' + n + '\\b').test(head), p.id + ' header defines ' + n);
    });
    ['aphexBeats', 'aphexKick', 'aphexLogo', 'aphexJourney', 'iResolution', 'iChannel3'].forEach(function (n) {
      assert.ok(head.indexOf(n) >= 0, p.id + ' header lacks ' + n);
    });
  });
});

test('a pass whose compile throws at startup does not stop the page: update throws once, naming it', function () {
  let kit: ShadertoyScene | null = null;
  const gl = new FakeRenderer(function () { return kit as ShadertoyScene; });
  gl.compileThrows = 'B';
  kit = new ShadertoyScene(desc(ALL), function () { return gl; });
  const logged: string[] = [];
  const e = console.error;
  console.error = function (m: string) { logged.push(String(m)); };
  try {
    kit.resize(800, 450); // main.ts calls this outside its scene-error handler
    kit.enter();
    assert.throws(function () { (kit as ShadertoyScene).update(frame(0)); }, /pass B failed to compile/);
    assert.throws(function () { (kit as ShadertoyScene).update(frame(1 / 60)); }, /pass B failed to compile/);
  } finally { console.error = e; }
  assert.equal(logged.filter(function (m) { return /pass B/.test(m); }).length, 1);
  assert.equal(gl.draws.length, 0);
});

test('entering clears every mip level too: a mipmapped target has its mips rebuilt after the clear', function () {
  const d = desc([{ id: 'A', glsl: SRC, channels: { 0: { source: 'A', filter: 'mipmap' } } },
    { id: 'cube', glsl: CUBE_SRC, channels: { 0: { source: 'cube', filter: 'mipmap' } } },
    { id: 'image', glsl: SRC, channels: { 0: { source: 'A' }, 1: { source: 'cube' } } }]);
  const { kit, gl } = make(d);
  kit.update(frame(0));
  const rebuilt = new Set(gl.mips.map(function (m) { return m.target.texture; }));
  ['A', 'cube'].forEach(function (id) {
    [0, 1].forEach(function (i) { assert.ok(rebuilt.has(texOf(kit, id, i)), id + ' target ' + i + ' mips rebuilt after the clear'); });
  });
  assert.ok(!rebuilt.has(texOf(kit, 'image', 0)), 'no mips, nothing to rebuild');
});

test('channel metadata: an empty channel has resolution 0; only the sound channel has a playback time', function () {
  const { kit } = make(desc([{ id: 'image', glsl: SRC, channels: { 1: { source: 'sound' }, 2: { source: 'grey-noise-small' } } }]));
  kit.update(frame(5));
  const u = kit.passes[0].material.uniforms;
  const res = (u.iChannelResolution.value as THREE.Vector3[]).map(function (v) { return v.toArray(); });
  assert.deepEqual(res, [[0, 0, 0], [512, 2, 1], [64, 64, 1], [0, 0, 0]]);
  assert.deepEqual(u.iChannelTime.value, [0, 5, 0, 0]);
});

test('iDate follows the wall clock across midnight', function () {
  const now = Date.now;
  const midnight = new Date(2026, 10, 29, 0, 0, 0).getTime();
  try {
    Date.now = function () { return midnight - 1000; };
    const { kit } = make(desc([{ id: 'image', glsl: SRC }]));
    kit.update(frame(0));
    const d = kit.passes[0].material.uniforms.iDate.value as THREE.Vector4;
    assert.deepEqual([d.x, d.y, d.z, Math.round(d.w)], [2026, 10, 28, 86399]);
    Date.now = function () { return midnight + 2000; };
    kit.update(frame(3));
    assert.deepEqual([d.x, d.y, d.z, Math.round(d.w)], [2026, 10, 29, 2]);
  } finally { Date.now = now; }
});

// The kit's code after the port's: every name in it must be the kit's own, a GLSL word, or Shadertoy's,
// so a port's macro (#define c ..., #define d ...) can never rewrite it
const WRAPPER_WORDS = ['void', 'main', 'vec2', 'vec3', 'vec4', 'int', 'out', 'uniform', 'gl_FragCoord', 'normalize', 'clamp',
  'any', 'isnan', 'isinf', 'if', 'mainImage', 'mainCubemap', 'iResolution', 'xy'];
test('the code the kit puts after a port uses only its own aphex names', function () {
  const kit = new ShadertoyScene(desc([{ id: 'A', glsl: '//PORT' }, { id: 'cube', glsl: '//PORT' }, { id: 'image', glsl: '//PORT' }]), function () { return null; });
  kit.passes.forEach(function (p) {
    const tail = p.material.fragmentShader.split('//PORT')[1].replace(/\/\/.*$/gm, '').replace(/\.[A-Za-z_]\w*/g, ''); // names, not .xy
    (tail.match(/[A-Za-z_][A-Za-z0-9_]*/g) || []).forEach(function (w) {
      assert.ok(/^aphex/.test(w) || WRAPPER_WORDS.indexOf(w) >= 0, p.id + ' wrapper uses ' + w);
    });
  });
});

// The NaN/Inf guard reads the STORED picture, in the quad that shows it. Compiled into a port's own program,
// after its mainImage, it blacked NIXIE's tubes on ANGLE Metal (captures nixie-final, nixie-noguard).
test('the image pass clamps to display values; the NaN/Inf guard is never in a port\'s program, only in the quad that shows it', function () {
  const kit = new ShadertoyScene(desc([{ id: 'A', glsl: '//PORT' }, { id: 'cube', glsl: '//PORT' }, { id: 'image', glsl: '//PORT' }]), function () { return null; });
  const tail = function (id: string): string {
    return kit.passes.filter(function (p) { return p.id === id; })[0].material.fragmentShader.split('//PORT')[1];
  };
  assert.ok(/clamp\(aphexColor, 0\.0, 1\.0\)/.test(tail('image')), tail('image'));
  assert.ok(!/clamp/.test(tail('A')) && !/clamp/.test(tail('cube')), 'buffers keep raw values');
  ['A', 'cube', 'image'].forEach(function (id) { assert.ok(!/isnan|isinf/.test(tail(id)), id + ' has a guard after the port'); });
  const show = (kit.scene.children[0] as THREE.Mesh).material as THREE.RawShaderMaterial;
  assert.ok(/isnan/.test(show.fragmentShader) && /isinf/.test(show.fragmentShader), 'the showing quad guards NaN and Inf');
});

// ---- the sound texture ----

function spectrum(o: Partial<AudioFrame>): Uint8Array {
  const out = new Uint8Array(1024);
  fillSound(out, audio(o), 1);
  return out;
}
function mean(a: Uint8Array, from: number, to: number): number {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i];
  return s / (to - from);
}
test('sound texture: silence is near zero, the wave sits at its centre', function () {
  const s = spectrum({ bass: 0, mid: 0, high: 0, kick: 0, intensity: 0, hasSignal: false });
  assert.ok(mean(s, 0, 512) < 4, 'spectrum ' + mean(s, 0, 512));
  assert.ok(Math.abs(mean(s, 512, 1024) - 128) < 2, 'wave ' + mean(s, 512, 1024));
});
test('sound texture: bass on the left, falling to the highs, nothing at the top', function () {
  const s = spectrum({ bass: 0.8, mid: 0.5, high: 0.4, kick: 0.5 });
  const bass = mean(s, 0, 4), mid = mean(s, 8, 40), high = mean(s, 80, 300), top = mean(s, 420, 512);
  assert.ok(bass > mid && mid > high && high > top, [bass, mid, high, top].join(' '));
  assert.ok(top < 8, 'top ' + top);
});
test('sound texture: the kick pumps the bass, the bands move their own region', function () {
  const base = { bass: 0.5, mid: 0.5, high: 0.5, kick: 0 };
  const kick = spectrum(Object.assign({}, base, { kick: 1 })), calm = spectrum(base);
  assert.ok(mean(kick, 0, 4) > mean(calm, 0, 4) + 30, 'kick');
  const hiMid = spectrum(Object.assign({}, base, { mid: 1 }));
  assert.ok(mean(hiMid, 8, 40) > mean(calm, 8, 40) + 15, 'mid');
  const hiHigh = spectrum(Object.assign({}, base, { high: 1 }));
  assert.ok(mean(hiHigh, 80, 300) > mean(calm, 80, 300) + 15, 'high');
  const wave = spectrum(Object.assign({}, base, { kick: 1 }));
  let dev = 0;
  for (let i = 512; i < 1024; i++) dev = Math.max(dev, Math.abs(wave[i] - 128));
  assert.ok(dev > 30, 'the wave swings with the kick ' + dev);
});

// ---- the picture's levels ----

// main.ts FINAL_FS, without vignette, grain and bloom
function aces(x: number): number { return Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14))); }
function toSRGB(c: number): number { return c < 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; }
const LEVELS = [0, 0.02, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99];
test('levels: what the kit writes comes out of the page\'s final pass as the Shadertoy colour', function () {
  [0, 0.5, 1].forEach(function (intensity) {
    LEVELS.forEach(function (v) {
      const out = toSRGB(aces(displayToPage(v, intensity) * (0.75 + 0.2 * intensity)));
      assert.ok(Math.abs(out - v) < 0.002, v + ' at intensity ' + intensity + ' came out ' + out);
    });
  });
  assert.ok(isFinite(displayToPage(1, 0)) && displayToPage(1, 0) < 8, 'white stays finite');
});
