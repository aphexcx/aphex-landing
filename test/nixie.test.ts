// Nixie's beat driver: it never throws or writes a non-number, whatever the page hands it, and the logo
// always reads: in a phrase's roll at most one tube scrambles at a time, and in a breakdown none does.
// And its Image pass holds no maths that GLSL leaves undefined (a NaN on some GPUs, a black blot after the bloom).
import test from 'node:test';
import assert from 'node:assert/strict';
import { IMAGE, LETTER_X, NixieDriver } from '../src/visualizer/scenes/nixie';
import { LETTER_CENTERS, LOGO_WIDTH } from '../src/visualizer/logo';
import { AudioFrame } from '../src/visualizer/audio';
import { Frame } from '../src/visualizer/scene';

function audio(): AudioFrame {
  return {
    time: 0, dt: 0, bpm: 126, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0, beat: 0, kick: 0,
    bass: 0, mid: 0, high: 0, level: 0, intensity: 0.6, dropFlash: 0, micState: 'live', hasSignal: true, locked: true,
    confidence: 1, breakdown: false, onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false,
  };
}
function frame(a: AudioFrame | undefined): Frame {
  return { audio: a as AudioFrame, t: 0, beats: 0, travel: 0, dt: 1 / 60, colors: null as unknown as Frame['colors'], variant: 0 };
}

/** Every uniform the driver writes is a finite number (arrays and vectors included). */
function allFinite(d: NixieDriver): boolean {
  const u = d.uniforms as unknown as Record<string, { value: unknown }>;
  return Object.keys(u).every(function (k) {
    const v = u[k].value as number | number[] | { x: number; y: number };
    if (typeof v === 'number') return Number.isFinite(v);
    if (Array.isArray(v)) return v.every(Number.isFinite);
    return Number.isFinite(v.x) && Number.isFinite(v.y);
  });
}

/** The demo's arrangement at 126 BPM: 64 beats with the kick, 32 without, a drop, round again. */
function run(d: NixieDriver, seconds: number, onFrame: (a: AudioFrame, f: Frame) => void): void {
  const a = audio();
  const f = frame(a);
  const spb = 60 / 126;
  let last = -1, intensity = 0.6, kick = 0, wasBreak = false;
  for (let s = 0; s * (1 / 60) < seconds; s++) {
    const t = s / 60;
    const beatPos = t / spb, bi = Math.floor(beatPos), loop = beatPos % 96;
    const groove = loop < 64, inBreak = loop >= 70;
    a.onBeat = bi !== last; last = bi;
    a.onDrop = wasBreak && groove; wasBreak = inBreak || (wasBreak && !groove);
    if (a.onBeat && groove) kick = 1;
    kick *= Math.exp(-9 / 60);
    intensity += ((inBreak ? 0.18 : groove ? 1 : 0.6) - intensity) * 0.05;
    a.beatPos = beatPos; a.beatPhase = beatPos - bi; a.beatIndex = bi; a.beatInBar = bi % 4;
    a.kick = kick; a.intensity = intensity; a.breakdown = inBreak; a.dropFlash = a.onDrop ? 1 : a.dropFlash * 0.98;
    f.t = t; f.beats = beatPos; f.travel += (1 / 60) * 2.1 * Math.min(1, 0.12 + 0.9 * intensity); f.variant = Math.floor(bi / 16);
    d.update(f);
    onFrame(a, f);
  }
}

test('the logo always reads: one tube scrambles at a time in a roll, none in a breakdown', function () {
  const d = new NixieDriver();
  let dropAt = -1e9, rolls = 0;
  run(d, 100, function (a, f) {
    if (a.onDrop) dropAt = f.t;
    const scrambling = d.uniforms.uNxRoll.value.filter(function (r) { return r >= 0; }).length;
    if (scrambling > 0) rolls++;
    if (f.t - dropAt < 1) return; // the drop scrambles all five at once, under the page's flash
    assert.ok(scrambling <= 1, 'at ' + f.t.toFixed(2) + ' s ' + scrambling + ' tubes scramble');
    if (a.intensity < 0.3) assert.equal(scrambling, 0, 'a tube scrambles in the breakdown at ' + f.t.toFixed(2) + ' s');
    assert.ok(allFinite(d), 'a uniform is not a number at ' + f.t.toFixed(2) + ' s');
  });
  assert.ok(rolls > 0, 'the tubes never roll');
});

// What the page may hand the driver at any time: it must not throw, and must write only numbers
const EDGES: Array<[string, (f: Frame) => void]> = [
  ['no audio at all', function (f) { f.audio = undefined as unknown as AudioFrame; }],
  ['a bpm of 0', function (f) { f.audio.bpm = 0; }],
  ['a dt of 0', function (f) { f.dt = 0; }],
  ['a negative dt', function (f) { f.dt = -1; }],
  ['a variant that is not a whole number', function (f) { f.variant = NaN; }],
  ['a negative beat index', function (f) { f.audio.beatIndex = -37; f.audio.beatInBar = 3; }],
  ['the director wrapping travel at 4096', function (f) { f.travel = f.t < 1 ? 4095.9 : 0.1; }],
  ['the scene coming back (t restarts)', function (f) { f.t = f.t < 1 ? 50 : 0; }],
];
for (const [name, edit] of EDGES) {
  test('the driver is safe with ' + name, function () {
    const d = new NixieDriver();
    const f = frame(audio());
    for (let s = 0; s < 120; s++) {
      f.t = s / 60; f.beats = s / 30; f.travel = s / 30; f.dt = 1 / 60; f.variant = 2;
      if (f.audio) f.audio.beatPhase = (s / 30) % 1;
      edit(f);
      assert.doesNotThrow(function () { d.update(f); });
      assert.ok(allFinite(d), name + ': a uniform is not a number');
    }
    const tb = d.uniforms.uNxTime.value;
    assert.ok(tb >= 0 && tb < 50000, name + ': background time ' + tb);
  });
}

test('a short visit leaves nothing behind: back on screen, no tube is scrambling or flashing', function () {
  const d = new NixieDriver();
  const a = audio();
  const f = frame(a);
  a.intensity = 1;
  a.beatIndex = 2; a.beatInBar = 2; a.beatPhase = 0.5; // mid-bar: no roll is due
  // a visit of 0.2 s with a drop in it at 0.15 s
  for (let s = 0; s <= 12; s++) {
    f.t = s / 60; a.onDrop = s === 9; d.update(f);
  }
  // the director brings the scene back: Frame.t starts again at 0
  a.onDrop = false;
  for (let s = 0; s <= 6; s++) {
    f.t = s / 60; d.update(f);
    assert.ok(d.uniforms.uNxRoll.value.every(function (r) { return r < 0; }), 'a tube scrambles at ' + f.t.toFixed(3) + ' s');
    assert.ok(d.uniforms.uNxHit.value.every(function (h) { return h === 0; }), 'a tube flashes at ' + f.t.toFixed(3) + ' s');
  }
});

test('the first visit starts calm: no tube flashes as if a roll had just landed', function () {
  const d = new NixieDriver();
  const a = audio();
  const f = frame(a);
  a.intensity = 0.15; a.beatIndex = 5; a.beatInBar = 1; a.beatPhase = 0.3; // a calm entry, mid-bar
  for (let s = 0; s < 30; s++) {
    f.t = s / 60; d.update(f);
    assert.ok(d.uniforms.uNxHit.value.every(function (h) { return h === 0; }), 'a tube flashes at ' + f.t.toFixed(3) + ' s');
  }
});

test('beat moves follow the music: the scene\'s own beat count moves nothing', function () {
  // two visits that entered at different moments: the same live music, different Frame.beats
  const d1 = new NixieDriver(), d2 = new NixieDriver();
  const a = audio();
  const f1 = frame(a), f2 = frame(a);
  const spb = 60 / 126;
  for (let s = 0; s < 60 * 40; s++) {
    const t = s / 60, beatPos = t / spb, bi = Math.floor(beatPos);
    a.beatPos = beatPos; a.beatPhase = beatPos - bi; a.beatIndex = bi; a.beatInBar = bi % 4;
    a.kick = Math.exp(-a.beatPhase * 4); a.intensity = 1;
    f1.t = f2.t = t; f1.travel = f2.travel = beatPos;
    f1.beats = beatPos + 0.4;   // came on 0.4 of a beat before a beat
    f2.beats = beatPos + 7.3;   // and another visit, 7.3 beats off
    d1.update(f1); d2.update(f2);
    const u1 = d1.uniforms as unknown as Record<string, { value: unknown }>;
    const u2 = d2.uniforms as unknown as Record<string, { value: unknown }>;
    for (const k of Object.keys(u1)) {
      assert.deepEqual(u2[k].value, u1[k].value, k + ' differs at ' + t.toFixed(2) + ' s');
    }
  }
});

/** Each call of fn in src, as its list of top-level arguments. */
function calls(src: string, fn: string): string[][] {
  const out: string[][] = [];
  const re = new RegExp('(^|[^A-Za-z0-9_])' + fn + '\\(', 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length, depth = 1, start = i;
    const args: string[] = [];
    for (; depth > 0 && i < src.length; i++) {
      const c = src[i];
      if (c === '(') depth++;
      else if (c === ')') { depth--; if (depth === 0) args.push(src.slice(start, i).trim()); }
      else if (c === ',' && depth === 1) { args.push(src.slice(start, i).trim()); start = i + 1; }
    }
    out.push(args);
  }
  return out;
}

// The class: a function whose result GLSL leaves undefined for some inputs gets a guarded argument
const GUARDS: Array<[string, (args: string[]) => boolean, string]> = [
  ['pow', function (a) { return /^max\(/.test(a[0]); }, 'its base is not max()-guarded (pow of a negative base)'],
  ['sqrt', function (a) { return /^max\(/.test(a[0]); }, 'its argument is not max()-guarded'],
  ['inversesqrt', function (a) { return /^max\(/.test(a[0]); }, 'its argument is not max()-guarded'],
  ['log', function (a) { return /^max\(/.test(a[0]); }, 'its argument is not max()-guarded'],
  ['log2', function (a) { return /^max\(/.test(a[0]); }, 'its argument is not max()-guarded'],
  ['asin', function (a) { return /^clamp\(/.test(a[0]); }, 'its argument is not clamped to -1..1'],
  ['acos', function (a) { return /^clamp\(/.test(a[0]); }, 'its argument is not clamped to -1..1'],
  ['atan', function (a) { return a.length < 2 || /abs\(|max\(/.test(a[1]); }, 'atan(y, x) where both can be 0'],
  ['normalize', function () { return false; }, 'normalize of what can be a zero vector'],
];
for (const [fn, ok, why] of GUARDS) {
  test('the Image pass guards every ' + fn + '()', function () {
    for (const args of calls(IMAGE, fn)) assert.ok(ok(args), fn + '(' + args.join(', ') + '): ' + why);
  });
}
test('the scan finds the calls it checks', function () {
  assert.ok(calls(IMAGE, 'pow').length >= 4 && calls(IMAGE, 'sqrt').length >= 4 && calls(IMAGE, 'atan').length >= 1);
  assert.equal(calls('a=pow(x,2.0)+pow(max(y,0.0),3.0);', 'pow').length, 2);
});

// The class: a lookup of the logo's field outside its texture repeats the border texel (clamp-to-edge)
// and smears a bright flag out of the letters at the texture's edges. Every cathode lookup stays inside.
test('every letter looks the logo field up inside its texture', function () {
  const halfTexelU = 0.5 / 512, halfTexelV = 0.5 / 128;
  assert.equal(LETTER_X.length, 10);
  LETTER_CENTERS.forEach(function (w, i) {
    const c = w / (LOGO_WIDTH / 2);
    const u0 = (c + LETTER_X[2 * i]) * 0.5 + 0.5, u1 = (c + LETTER_X[2 * i + 1]) * 0.5 + 0.5;
    assert.ok(u0 >= halfTexelU - 1e-9, 'letter ' + i + ' reaches u = ' + u0);
    assert.ok(u1 <= 1 - halfTexelU + 1e-9, 'letter ' + i + ' reaches u = ' + u1);
    assert.ok(LETTER_X[2 * i] < 0 && LETTER_X[2 * i + 1] > 0, 'letter ' + i + ' keeps its centre');
  });
  const v1 = 0.235 * 2 + 0.5; // the shader's y clamp
  assert.ok(v1 <= 1 - halfTexelV && 1 - v1 >= halfTexelV);
  assert.ok(/clamp\(q\.x,uNxLX\[2\*i\],uNxLX\[2\*i\+1\]\)/.test(IMAGE), 'the Image pass clamps with LETTER_X');
  assert.equal((IMAGE.match(/aphexSdfTex|aphexLogoTex|aphexLogo\(/g) || []).length, 1, 'one logo lookup, in letterSd');
});
