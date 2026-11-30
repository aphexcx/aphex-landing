// The page's film grain (src/visualizer/main.ts, FINAL_FS and resize()): it reads as film grain, not as gray static.
// 1. Tone: black stays black, the mean over the noise is the picture, the most in the low mids and mids, little in
//    the highlights, one strength in display light. Main's grain (linear light, then the sRGB curve) lifted black.
// 2. Pattern: an integer hash, soft, a new pattern every film frame, no repeat inside the frame, the same after six
//    hours as in the first minute.
// 3. Size: the final pass draws the grain at the size the window has at full quality, so its size on the screen does
//    not follow the automatic quality.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { climbDown, describe, RUNGS, targetSize } from '../src/visualizer/targets';

const SRC = readFileSync('src/visualizer/main.ts', 'utf8');
const FINAL = (SRC.match(/const FINAL_FS = \/\* glsl \*\/ `([\s\S]*?)`;/) || [])[1] || '';
const LSB = 1 / 255;

function line(src: string, re: RegExp, what: string): string {
  const m = re.exec(src);
  assert.ok(m, what + ': its line is not in main.ts any more; update this test with it');
  return m![1];
}
/** A line of this repo's own code, evaluated: plain arithmetic only, nothing else is run. */
function arith(expr: string, args: string[]): (...v: number[]) => number {
  assert.ok(/^[A-Za-z0-9_\s.+\-*/()]+$/.test(expr), 'not plain arithmetic: ' + expr);
  // eslint-disable-next-line no-new-func
  return new Function(...args, 'return ' + expr + ';') as (...v: number[]) => number;
}

test('the final pass was found', function () {
  assert.ok(FINAL.length > 500);
});

// ---- 1. Tone -------------------------------------------------------------------------------------------------
// A grain is out(v, n): the display value a channel at display level v becomes for the noise n in -1..1.

function fromSRGB(v: number): number { return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
function toSRGB(c: number): number { return c < 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; }

/** Main before this change (fd4fad7): col += (n - 0.5) * 0.035 in linear light, n uniform in 0..1, then
 *  toSRGB(max(col, 0)); the framebuffer clamps at 1. */
function mainOut(v: number, n: number): number {
  return Math.min(1, toSRGB(Math.max(fromSRGB(v) + n * 0.035 * 0.5, 0)));
}
/** The density of main's noise (uniform) and of this one's (the mean of four uniform values in -1..1). */
function uniformPdf(n: number): number { return Math.abs(n) <= 1 ? 0.5 : 0; }
function fourPdf(n: number): number {
  const s = 2 * (n + 1); // the sum of four uniform values in 0..1: Irwin-Hall, n = 4
  let f = 0;
  const C = [1, 4, 6, 4, 1];
  for (let k = 0; k <= 4; k++) if (s > k) f += (k % 2 ? -1 : 1) * C[k] * Math.pow(s - k, 3);
  return Math.max(0, f / 6) * 2;
}
/** The mean of out(v, n) over the noise (Simpson's rule), and its extremes over -1..1. */
function stats(out: (v: number, n: number) => number, pdf: (n: number) => number, v: number): { mean: number; lo: number; hi: number; moves: number } {
  const N = 4000;
  let mean = 0, lo = Infinity, hi = -Infinity, moves = 0;
  for (let i = 0; i <= N; i++) {
    const n = -1 + 2 * i / N;
    const o = out(v, n);
    const w = (i === 0 || i === N ? 1 : i % 2 ? 4 : 2) * (2 / N) / 3;
    mean += w * pdf(n) * o;
    lo = Math.min(lo, o); hi = Math.max(hi, o);
    moves = Math.max(moves, Math.abs(o - v));
  }
  return { mean, lo, hi, moves };
}

const GRAIN = arith(line(SRC, /const GRAIN = ([^;]+);/, 'the grain\'s strength'), [])();
/** This change's grain, evaluated from the shipped shader's own expression. */
const grainExpr = line(FINAL, /vec3 grain\(vec3 v, float n\) \{ return ([^;]+); \}/, 'the grain in display light');
const headOut = (function () {
  const f = arith(grainExpr.replace(/(\d)\.(?!\d)/g, '$1.0'), ['v', 'n', 'uGrain']);
  return function (v: number, n: number): number { return f(v, n, GRAIN); };
})();

/** What the grain may do at one display level; an empty list is a pass. */
function faults(out: (v: number, n: number) => number, pdf: (n: number) => number, v: number, most: number): string[] {
  const s = stats(out, pdf, v);
  const bad: string[] = [];
  const at = (x: number): string => (x / LSB).toFixed(2) + '/255';
  if (v === 0 && (s.hi !== 0 || s.lo !== 0)) bad.push('black is lifted: up to ' + at(s.hi));
  if (Math.abs(s.mean - v) > 0.02 * LSB) bad.push('its mean moves the picture by ' + at(s.mean - v));
  if (s.lo < 0 || s.hi > 1) bad.push('it leaves 0..1 (the framebuffer would clamp: a bias)');
  if (s.moves > most + 1e-12) bad.push('it moves the level by up to ' + at(s.moves) + ', more than ' + at(most));
  return bad;
}

const LEVELS = [0, 0.02, 0.18, 0.5, 0.9, 1];
/** The documented shape: 6.75 v (1 - v)^2, 0 at black and white, 1 at a third, little in the highlights. */
function shape(v: number): number { return 6.75 * v * (1 - v) * (1 - v); }

test('tone: the strength is quiet (at most 8/255 at any level; 0 is no grain)', function () {
  assert.ok(GRAIN >= 0 && GRAIN <= 8 * LSB, 'GRAIN = ' + (GRAIN / LSB).toFixed(2) + '/255');
});

for (const v of LEVELS) {
  test('tone: level ' + v + ': black stays black, the mean is the picture, the noise\'s extremes move it by GRAIN * shape', function () {
    assert.deepEqual(faults(headOut, fourPdf, v, GRAIN), []);
    assert.ok(Math.abs(headOut(v, 1) - (v + GRAIN * shape(v))) < 1e-12, 'n = +1: ' + headOut(v, 1));
    assert.ok(Math.abs(headOut(v, -1) - (v - GRAIN * shape(v))) < 1e-12, 'n = -1: ' + headOut(v, -1));
    if (v === 0) for (const n of [-1, -0.5, 0, 0.5, 1]) assert.equal(headOut(0, n), 0);
  });
}

test('tone: main\'s grain fails the same table at black and at 0.02 (black lifted to 36/255)', function () {
  for (const v of [0, 0.02]) assert.notDeepEqual(faults(mainOut, uniformPdf, v, 8 * LSB), [], 'level ' + v);
  assert.ok(Math.abs(mainOut(0, 1) - 35.8 * LSB) < 0.1 * LSB, 'main lifts black to ' + (mainOut(0, 1) / LSB).toFixed(1) + '/255');
});

test('tone: the most in the low mids and mids, little in the highlights, nothing at black or white', function () {
  assert.equal(shape(0), 0);
  assert.equal(shape(1), 0);
  assert.ok(Math.abs(shape(1 / 3) - 1) < 1e-12, 'the peak, at a third, is 1');
  for (let v = 0; v <= 1; v += 1 / 256) assert.ok(shape(v) <= 1 + 1e-12 && shape(v) >= 0, 'shape(' + v + ')');
  assert.ok(shape(0.18) > 0.8 && shape(0.5) > 0.8, 'low mids and mids');
  assert.ok(shape(0.02) < 0.15, 'the darks');
  assert.ok(shape(0.9) < 0.1, 'the highlights');
});

// ---- 2. Pattern ----------------------------------------------------------------------------------------------
// The shader's integer hash (pcg3d, Jarzynski & Olano 2020; its .x), mirrored: uint arithmetic with Math.imul.
// A frame as rows of one 2D hash further down (pcg2d at y + 65536 * frame) was tried first: its next frame came
// out correlated with it (r = -0.05), which the 'new pattern' check below caught.
function pcg3dx(x: number, y: number, z: number): number {
  x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
  y = (Math.imul(y, 1664525) + 1013904223) >>> 0;
  z = (Math.imul(z, 1664525) + 1013904223) >>> 0;
  x = (x + Math.imul(y, z)) >>> 0;
  y = (y + Math.imul(z, x)) >>> 0;
  z = (z + Math.imul(x, y)) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  y = (y ^ (y >>> 16)) >>> 0;
  z = (z ^ (z >>> 16)) >>> 0;
  return (x + Math.imul(y, z)) >>> 0;
}
/** White noise in -1..1 (mean 0) at a pixel corner of a film frame, as white() in the shader. */
function white(x: number, y: number, film: number): number { return (pcg3dx(x >>> 0, y >>> 0, film) >>> 8) * (2 / 16777216) - (1 - 1 / 16777216); }
const FPS = arith(line(SRC, /const GRAIN_FPS = ([^;]+);/, 'the grain\'s rate'), [])();
const WRAP = Number(line(SRC, /fu\.uFilm\.value = Math\.floor\(now \* GRAIN_FPS\) % (\d+);/, 'the film frame'));
/** The noise of a w x h patch at (x0, y0) of the frame shown t seconds after the page opened. */
function patch(t: number, x0: number, y0: number, w: number, h: number): Float64Array {
  const film = Math.floor(t * FPS) % WRAP;
  const c = new Float64Array((w + 1) * (h + 1));
  for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) c[j * (w + 1) + i] = white(x0 + i, y0 + j, film);
  const n = new Float64Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * (w + 1) + i;
    n[j * w + i] = (c[k] + c[k + 1] + c[k + w + 1] + c[k + w + 2]) * 0.25;
  }
  return n;
}
function corr(a: Float64Array, b: Float64Array): number {
  let ma = 0, mb = 0;
  for (let i = 0; i < a.length; i++) { ma += a[i]; mb += b[i]; }
  ma /= a.length; mb /= b.length;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { const x = a[i] - ma, y = b[i] - mb; ab += x * y; aa += x * x; bb += y * y; }
  return ab / Math.sqrt(aa * bb);
}

test('pattern: the shader hashes integers the way this test does (no sin)', function () {
  const code = FINAL.replace(/\s+/g, ' ');
  assert.ok(!/\bsin\(/.test(code), 'no sin hash');
  for (const s of [
    'uvec3 pcg3d(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }',
    'float white(uvec3 p) { return float(pcg3d(p).x >> 8u) * (2.0 / 16777216.0) - (1.0 - 1.0 / 16777216.0); }',
    'uvec3 p = uvec3(uvec2(gl_FragCoord.xy), uint(uFilm));',
    'float n = (white(p) + white(p + uvec3(1u, 0u, 0u)) + white(p + uvec3(0u, 1u, 0u)) + white(p + uvec3(1u, 1u, 0u))) * 0.25;',
    'float dz = white(p + uvec3(0u, 0u, 65536u)) * 0.5 / 255.0;',
    'gl_FragColor = vec4(grain(clamp(toSRGB(col), 0.0, 1.0), n) + dz, 1.0);',
  ]) assert.ok(code.indexOf(s) >= 0, 'the shader has: ' + s);
  assert.ok(FPS >= 24 && FPS <= 30, 'film\'s rate');
  assert.ok(wrapOk(WRAP, FPS), 'the film frame wraps at ' + WRAP + ' (' + (WRAP / FPS).toFixed(0) + ' s)');
  assert.ok(!wrapOk(21, FPS), 'the guard sees a wrap of 21 (0.7 s)');
});
/** The film frame's wrap: the patterns repeat no sooner than every ten minutes, a float holds it exactly, and it
 *  stays under the dither's hash (z + 65536). */
function wrapOk(wrap: number, fps: number): boolean { return wrap / fps > 600 && wrap <= 65536; }

// The dither: d uniform in -0.5..0.5 of a step of 255, then the framebuffer rounds to the nearest step (and clamps).
// Black stays 0 for every noise and dither; the rounded mean is the picture (to a hundredth of a step), so the
// darks keep their level and their gradients do not band.
test('dither: after the 8-bit rounding, black stays 0 and the mean of every level is the picture', function () {
  const round = function (x: number): number { return Math.min(255, Math.max(0, Math.round(x * 255))); };
  for (const v of [0, 0.3 / 255, 0.5 / 255, 2.7 / 255, 0.02, 0.18, 0.5, 0.9, 254.6 / 255, 1]) {
    let mean = 0, wsum = 0, most = 0;
    const N = 200, M = 200;
    for (let i = 0; i <= N; i++) {
      const n = -1 + 2 * i / N, wn = fourPdf(n);
      for (let j = 0; j < M; j++) {
        const d = ((j + 0.5) / M - 0.5) / 255;
        const o = round(headOut(v, n) + d);
        mean += wn * o; wsum += wn; most = Math.max(most, o);
      }
    }
    mean /= wsum;
    if (v === 0) assert.equal(most, 0, 'black rounds to 0');
    assert.ok(Math.abs(mean - v * 255) < 0.01, 'level ' + (v * 255).toFixed(2) + '/255: the rounded mean is ' + mean.toFixed(3));
  }
});

const W = 512;
for (const [name, t] of [['the first second', 0], ['after 2 h', 7200], ['after 6 h', 21600]] as Array<[string, number]>) {
  test('pattern: ' + name + ': soft, mean 0, a new pattern every film frame, no repeat inside the frame', function () {
    const a = patch(t, 0, 0, W, W);
    let m = 0, s = 0, lo = Infinity, hi = -Infinity;
    for (const x of a) { m += x; s += x * x; lo = Math.min(lo, x); hi = Math.max(hi, x); }
    m /= a.length; s = Math.sqrt(s / a.length - m * m);
    assert.ok(Math.abs(m) < 0.005, 'mean ' + m);
    assert.ok(Math.abs(s - 1 / Math.sqrt(12)) < 0.005, 'spread ' + s + ' (the mean of four uniform values: 0.289)');
    assert.ok(lo >= -1 && hi <= 1, 'in -1..1');
    // soft: a pixel shares two of its four corners with each neighbour; nothing beyond them
    const right = patch(t, 1, 0, W, W), down = patch(t, 0, 1, W, W), two = patch(t, 2, 0, W, W);
    assert.ok(Math.abs(corr(a, right) - 0.5) < 0.02 && Math.abs(corr(a, down) - 0.5) < 0.02, 'soft: neighbours share half');
    assert.ok(Math.abs(corr(a, two)) < 0.02, 'no wider structure');
    // a new pattern on the next film frame, and none of this frame's patches repeats anywhere in a 4K frame
    assert.ok(Math.abs(corr(a, patch(t + 1 / FPS, 0, 0, W, W))) < 0.02, 'the next film frame is a new pattern');
    for (const [dx, dy] of [[512, 0], [1024, 0], [2048, 0], [3328, 0], [0, 512], [0, 1024], [0, 1648], [1536, 1024]]) {
      assert.ok(Math.abs(corr(a, patch(t, dx, dy, W, W))) < 0.02, 'a repeat at ' + dx + ',' + dy);
    }
  });
}

// ---- 3. Size -------------------------------------------------------------------------------------------------
// resize(): the scenes draw at targetSize(..., quality(), rung) and the final pass draws the canvas. The grain is
// one canvas pixel (soft), so its size on the screen is the device pixels per canvas pixel.
const canvasArgs = line(SRC, /const out = targetSize\(cw, ch, ratio, ([^)]+)\);/, 'the canvas size').split(',').map(function (s) { return s.trim(); });
/** Device pixels per canvas pixel (the grain's size) for a 1920x1080 window: the canvas is 1920x1080 at ratio 1, and
 *  2880x1620 (the ratio cap and the pixel budget) at ratio 2. */
const GRAIN_PX: Record<number, number> = { 1: 1, 2: 4 / 3 };
for (const ratio of [1, 2]) {
  for (const q of [1, 0.85, 0.6]) {
    test('size: a 1920x1080 window at device pixel ratio ' + ratio + ', quality ' + q + ': the grain is ' + GRAIN_PX[ratio].toFixed(2) + ' device pixels, whatever the quality', function () {
      assert.deepEqual(canvasArgs, ['1', '1'], 'the canvas follows neither the quality nor the rung');
      const head = 1920 * ratio / targetSize(1920, 1080, ratio, Number(canvasArgs[0]), Number(canvasArgs[1])).w;
      const main = 1920 * ratio / targetSize(1920, 1080, ratio, q, 1).w; // main drew the canvas at the scenes' size
      assert.ok(Math.abs(head - GRAIN_PX[ratio]) < 1e-9, 'the grain is ' + head.toFixed(4) + ' device pixels');
      if (q < 1) assert.ok(main > head * 1.1, 'main\'s grain grew with the quality: ' + main.toFixed(2) + ' device pixels');
    });
  }
}

// resize() itself, from main.ts, with a fake window, renderer and canvas. three's setPixelRatio sets the size too, and
// setting a canvas's size clears and reallocates its drawing buffer: a quality step (the governor's) must not.
const RESIZE = line(SRC, /\n  function resize\(\): void \{\n([\s\S]*?)\n  \}\n/, 'resize()');
function resizeHarness(): { resize: () => void; calls: string[]; built: string[]; win: { innerWidth: number; innerHeight: number; devicePixelRatio: number }; setQ: (q: number) => void } {
  const calls: string[] = [], built: string[] = [];
  const canvas = { width: 300, height: 150, style: { width: '', height: '' } };
  const renderer = {
    setPixelRatio: function (r: number): void { calls.push('setPixelRatio ' + r); },
    setSize: function (w: number, h: number): void { calls.push('setSize ' + w + 'x' + h); canvas.width = w; canvas.height = h; },
  };
  const win = { innerWidth: 1920, innerHeight: 1080, devicePixelRatio: 1 };
  let q = 1;
  // eslint-disable-next-line no-new-func
  const make = new Function('window', 'canvas', 'renderer', 'quality', 'targetSize', 'climbDown', 'build', 'complete', 'describe', 'RUNGS', 'U', 'scenes',
    'let lost = false, rung = 0, W = 0, H = 0, drawable = false, targetsNote = "";\nreturn function resize() {\n' + RESIZE + '\n};');
  const resize = make(win, canvas, renderer, function () { return q; }, targetSize, climbDown,
    function (_r: unknown, w: number, h: number) { built.push(w + 'x' + h); }, function () { return true; }, describe, RUNGS,
    { uRes: { value: { set: function () { /* */ } } } }, []) as () => void;
  return { resize, calls, built, win, setQ: function (x: number) { q = x; } };
}

test('resize(): the canvas is sized from the window; a quality step rebuilds the scenes\' targets and leaves the canvas untouched', function () {
  const h = resizeHarness();
  h.setQ(0.6);
  h.resize(); // the first call, at quality 0.6: the scenes at 0.6, the canvas at the full-quality size
  assert.deepEqual(h.built, ['1152x648']);
  assert.deepEqual(h.calls, ['setPixelRatio 1', 'setSize 1920x1080']);
  h.calls.length = 0;
  for (const q of [0.85, 1, 0.72, 0.44]) { // the governor's steps
    h.setQ(q);
    h.resize();
  }
  assert.deepEqual(h.built.slice(1), ['1632x918', '1920x1080', '1382x777', '844x475'], 'the scenes\' targets follow the quality');
  assert.deepEqual(h.calls, [], 'the canvas is left as it is (no setPixelRatio, no setSize)');
  h.win.innerWidth = 1280; h.win.innerHeight = 720;
  h.resize(); // a new window: the canvas follows it
  assert.deepEqual(h.calls, ['setPixelRatio 1', 'setSize 1280x720']);
});
