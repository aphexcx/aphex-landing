// Nixie's beat driver: it never throws or writes a non-number, whatever the page hands it, and the logo
// always reads: in a phrase's roll at most one tube scrambles at a time, and in a breakdown none does.
// And its Image pass holds no maths that GLSL leaves undefined (a NaN on some GPUs, a black blot after the bloom).
// Its own exit and entrance (the tubes' power): exactly the usual show at rest, run back frame for frame, bounded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { IMAGE, LETTER_X, MOVES, NixieDriver, PowerStyle, TubePower, tubePower } from '../src/visualizer/scenes/nixie';
import { LETTER_CENTERS, LOGO_WIDTH } from '../src/visualizer/logo';
import { AudioFrame } from '../src/visualizer/audio';
import { AT_REST, Frame, Moment, Scene } from '../src/visualizer/scene';
import { Director } from '../src/visualizer/director';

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

// ---- Its own exit and entrance (transitions-interface.md): the tubes' power ----

/** Every uniform's value, copied (so two drivers, or two frames, compare bit for bit). */
function snap(d: NixieDriver): string {
  const u = d.uniforms as unknown as Record<string, { value: unknown }>;
  return JSON.stringify(Object.keys(u).map(function (k) {
    const v = u[k].value as number | number[] | { x: number; y: number };
    return [k, typeof v === 'number' ? v : Array.isArray(v) ? v.slice() : [v.x, v.y]];
  }));
}
/** The driver's own state (what decides every frame after this one), without its scratch object. */
function state(d: NixieDriver): string {
  const o = d as unknown as Record<string, unknown>;
  return JSON.stringify(Object.keys(o).filter(function (k) { return k !== 'uniforms' && k !== 'tp'; }).map(function (k) { return [k, o[k]]; }));
}

test('it declares its own moves where it has one, inside each moment\'s length', function () {
  assert.deepEqual(MOVES, {
    exit: { break: { own: 8, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 12, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
  });
  // own + its hand-over within the moment's longest (drop 1, break 32, return 4, phrase 8); a drop's under is a cut
  const most: Record<string, number> = { drop: 1, break: 32, return: 4, phrase: 8 };
  for (const side of [MOVES.exit, MOVES.arrive] as unknown as Array<Record<string, { own: number; under: string }>>) {
    for (const k of Object.keys(side)) {
      const o = side[k];
      assert.ok(o.own + (o.under === 'cut' ? 0 : 1) <= most[k], k + ': ' + o.own + ' beats');
    }
  }
});

test('at rest it is exactly the usual show: AT_REST, or a change that is not its own, changes no uniform', function () {
  // three drivers through the demo's arrangement: frames without the change fields (the show before moves),
  // frames AT_REST, and frames of a change that is not its own (exit and arrive run, own false)
  const d0 = new NixieDriver(), d1 = new NixieDriver(), d2 = new NixieDriver();
  let n = 0;
  run(d0, 100, function (a, f) {
    const f1 = Object.assign({}, f, AT_REST);
    const f2 = Object.assign({}, f, { exit: (n % 300) / 300, arrive: ((n + 77) % 300) / 300, moment: 'phrase' as Moment, own: false, moveBeats: 4 });
    n++;
    d1.update(f1); d2.update(f2);
    const s0 = snap(d0);
    assert.equal(snap(d1), s0, 'AT_REST differs at ' + f.t.toFixed(2) + ' s');
    assert.equal(snap(d2), s0, 'a change not its own differs at ' + f.t.toFixed(2) + ' s');
  });
  assert.deepEqual(d0.uniforms.uNxPow.value, [1, 1, 1, 1, 1]);
  assert.deepEqual(d0.uniforms.uNxFill.value, [1, 1, 1, 1, 1]);
  assert.equal(d0.uniforms.uNxRoom.value, 1);
});

/** A frame of its own move: exit (if `out`) or arrive at v, for the moment. */
function own(f: Frame, out: boolean, v: number, moment: Moment, beats: number): Frame {
  return Object.assign({}, f, { exit: out ? v : 0, arrive: out ? 1 : v, moment: moment, own: true, moveBeats: beats });
}

// A change called off: the move runs part way and back. The show ends as if it had never moved, frame for frame.
const CALLOFFS: Array<[string, boolean, Moment, number]> = [
  ['the exit into a breakdown', true, 'break', 0.6],
  ['the exit at a phrase', true, 'phrase', 0.6],
  ['the entrance at a breakdown', false, 'break', 0.4],
  ['the entrance at a return', false, 'return', 0.4],
  ['the entrance at a phrase', false, 'phrase', 0.4],
  ['the entrance on a drop', false, 'drop', 0.4],
];
for (const [name, out, moment, peak] of CALLOFFS) {
  test(name + ' called off ends as if it had never moved, frame for frame', function () {
    // the reference never moves; the other runs the move 10 s in (2 s out to its peak and back), through the
    // demo's arrangement (rolls, flashes, a drop), then simply plays
    const ref = new NixieDriver(), d = new NixieDriver();
    const N = 240;
    let s = 0, moved = false;
    run(ref, 60, function (a, f) {
      s++;
      const k = s - 600;
      let g: Frame = Object.assign({}, f, AT_REST);
      if (k >= 0 && k < N) {
        const x = (k <= N / 2 ? k / (N / 2) : 2 - k / (N / 2)) * peak; // 0 to its peak and back
        g = own(f, out, x, moment, 8); // leaving: exit 0..0.6..0; arriving: arrive 0..0.4..0 (then not shown)
      }
      d.update(g);
      if (k > 0 && k < N && snap(d) !== snap(ref)) moved = true;
      if (k >= N) {
        assert.equal(snap(d), snap(ref), name + ': differs ' + ((k - N) / 60).toFixed(2) + ' s after the move');
        assert.equal(state(d), state(ref), name + ': its state differs after the move');
      }
    });
    assert.ok(moved, name + ': the move changed nothing');
  });
}

/** What a tube shows: every value the move writes, finite and in range. */
function checkTubes(d: NixieDriver, at: string): void {
  const u = d.uniforms;
  assert.ok(allFinite(d), at + ': a uniform is not a number');
  for (let i = 0; i < 5; i++) {
    assert.ok(u.uNxPow.value[i] >= 0 && u.uNxPow.value[i] <= 1, at + ': power ' + u.uNxPow.value[i]);
    assert.ok(u.uNxFill.value[i] >= 0 && u.uNxFill.value[i] <= 1, at + ': fill ' + u.uNxFill.value[i]);
    assert.ok(u.uNxHit.value[i] >= 0 && u.uNxHit.value[i] <= 2, at + ': flash ' + u.uNxHit.value[i]);
  }
  assert.ok(u.uNxRoom.value >= 0 && u.uNxRoom.value <= 1, at + ': room ' + u.uNxRoom.value);
  assert.ok(u.uNxZoom.value > 0.5 && u.uNxZoom.value < 1.5, at + ': zoom ' + u.uNxZoom.value);
}

const MOVE_CASES: Array<[string, boolean, Moment, number]> = [
  ['exit break', true, 'break', 8], ['exit phrase', true, 'phrase', 4],
  ['entrance drop', false, 'drop', 1], ['entrance break', false, 'break', 12],
  ['entrance return', false, 'return', 3], ['entrance phrase', false, 'phrase', 4],
];
for (const bpm of [120, 128, 140, 174]) {
  test('a whole exit and entrance at ' + bpm + ' BPM is finite and bounded, with a dt of 0 and a stall', function () {
    for (const [name, out, moment, beats] of MOVE_CASES) {
      const d = new NixieDriver();
      const a = audio();
      a.bpm = bpm; a.intensity = moment === 'break' ? 0.2 : 1;
      const f = frame(a);
      const spb = 60 / bpm, frames = Math.ceil(beats * spb * 60);
      let t = 0;
      for (let s = 0; s <= frames + 30; s++) {
        const stall = s === 7, still = s % 5 === 3; // a 0.5 s stall, and frames with a dt of 0
        f.dt = stall ? 0.5 : still ? 0 : 1 / 60;
        t += f.dt;
        const bp = t / spb;
        a.beatPos = bp; a.beatIndex = Math.floor(bp); a.beatPhase = bp - a.beatIndex; a.beatInBar = a.beatIndex % 4;
        a.kick = Math.exp(-a.beatPhase * 6); a.onDrop = moment === 'drop' && s === 0;
        f.t = t; f.beats = bp; f.travel = bp;
        d.update(own(f, out, Math.min(1, s / frames), moment, beats));
        checkTubes(d, name + ' at ' + bpm + ' BPM, frame ' + s);
      }
    }
  });
}

/** The five tubes' power through a move at 60 fps, at a fixed show time (the neon's stutter held still). */
function sweep(style: PowerStyle, frames: number, fn: (q: number, p: TubePower[]) => void): void {
  const o: TubePower[] = [0, 1, 2, 3, 4].map(function () { return { pow: 0, fill: 0, roll: false, hit: 0, on: false }; });
  for (let s = 0; s <= frames; s++) {
    const q = s / frames;
    for (let i = 0; i < 5; i++) tubePower(style, q, i, 0.01, o[i]);
    fn(q, o);
  }
}

test('nothing comes on or goes out in one frame: the largest change a frame at 174 BPM', function () {
  // by style, over the frames of its shortest use at 174 BPM (a drop entrance is one beat: about 21 frames): the
  // most a tube's power, its plate (where no digit rolls in front of it) or the room changes in one frame
  const spb = 60 / 174;
  const CASES: Array<[PowerStyle, number, number]> = [['down', 8, 0.08], ['scramble', 4, 0.25], ['warm', 12, 0.08], ['strike', 3, 0.3], ['slam', 1, 0.35]];
  for (const [style, beats, most] of CASES) {
    const frames = Math.round(beats * spb * 60);
    let prev: number[] | null = null, worst = 0;
    sweep(style, frames, function (q, p) {
      const now: number[] = [];
      for (let i = 0; i < 5; i++) {
        now.push(p[i].pow);
        now.push(!p[i].roll && style !== 'strike' && style !== 'scramble' && style !== 'slam' ? p[i].fill : -1);
      }
      now.push(p.reduce(function (s, x) { return s + x.pow; }, 0) / 5);
      if (prev) for (let j = 0; j < now.length; j++) if (now[j] >= 0 && prev[j] >= 0) worst = Math.max(worst, Math.abs(now[j] - prev[j]));
      prev = now;
    });
    assert.ok(worst <= most, style + ': ' + worst.toFixed(3) + ' in one frame (at most ' + most + ')');
  }
});

test('the logo reads through every move: one tube rolls at a time (a drop scrambles all, under its flash)', function () {
  for (const style of ['down', 'scramble', 'warm', 'strike'] as PowerStyle[]) {
    let rolled = 0;
    sweep(style, 2000, function (q, p) {
      const n = p.filter(function (x) { return x.roll; }).length;
      assert.ok(n <= 1, style + ': ' + n + ' tubes roll at q ' + q.toFixed(3));
      if (style === 'down' || style === 'warm') assert.equal(n, 0, style + ' rolls a tube');
      rolled += n;
    });
    if (style === 'strike' || style === 'scramble') assert.ok(rolled > 0, style + ' never rolls');
  }
  // coming in they land left to right (going out, right to left: the same windows run back)
  for (const style of ['warm', 'strike', 'slam'] as PowerStyle[]) {
    const firstOn = [-1, -1, -1, -1, -1];
    sweep(style, 2000, function (q, p) { p.forEach(function (x, i) { if (x.on && firstOn[i] < 0) firstOn[i] = q; }); });
    for (let i = 1; i < 5; i++) assert.ok(firstOn[i] > firstOn[i - 1], style + ': tube ' + i + ' lands before tube ' + (i - 1));
  }
  // and in the driver, while a move plays the beat's own rolls wait: one tube rolls at a time in a phrase's
  // last bar too (where the beat rolls them one by one)
  const d = new NixieDriver();
  const a = audio(); a.intensity = 1;
  const f = frame(a);
  const spb = 60 / 126, frames = Math.round(4 * spb * 60);
  for (let s = 0; s <= frames; s++) {
    const bp = 12 + s / frames * 4; // the phrase's last bar
    a.beatPos = bp; a.beatIndex = Math.floor(bp); a.beatPhase = bp - a.beatIndex; a.beatInBar = a.beatIndex % 4;
    f.t = s / 60;
    d.update(own(f, true, s / frames, 'phrase', 4));
    const n = d.uniforms.uNxRoll.value.filter(function (r) { return r >= 0; }).length;
    assert.ok(n <= 1, n + ' tubes roll at beat ' + bp.toFixed(2) + ' of the exit at a phrase');
  }
});

test('at both ends of a move the tubes are exactly as usual, or cold', function () {
  for (const style of ['down', 'scramble', 'warm', 'strike', 'slam'] as PowerStyle[]) {
    for (let i = 0; i < 5; i++) {
      const o: TubePower = { pow: 0, fill: 0, roll: true, hit: 1, on: false };
      assert.deepEqual(tubePower(style, 1, i, 3.3, o), { pow: 1, fill: 1, roll: false, hit: 0, on: true }, style + ' at rest');
      tubePower(style, 0, i, 3.3, o);
      assert.ok(o.pow === 0 && o.fill === 0 && !o.roll && o.hit === 0, style + ': tube ' + i + ' is not cold at the far end');
    }
  }
});

test('a move a drop interrupts runs out from where it was, with no jump', function () {
  // v4: own, moment and moveBeats are kept; the exit runs on to 1 over the drop's hand-over (one beat at 174)
  const d = new NixieDriver();
  const a = audio(); a.intensity = 1;
  const f = frame(a);
  const frames = Math.round(8 * (60 / 174) * 60), hand = Math.round((60 / 174) * 60), cut = Math.round(frames * 0.3);
  let prev: number[] | null = null;
  for (let s = 0; s <= cut + hand; s++) {
    const x = s <= cut ? s / frames : cut / frames + (1 - cut / frames) * (s - cut) / hand;
    f.t = s / 60;
    d.update(own(f, true, Math.min(1, x), 'break', 8));
    const now = d.uniforms.uNxPow.value.concat(d.uniforms.uNxFill.value, [d.uniforms.uNxRoom.value]);
    if (prev) {
      const p = prev;
      now.forEach(function (v, j) { assert.ok(Math.abs(v - p[j]) <= 0.45, 'a jump of ' + Math.abs(v - p[j]).toFixed(3) + ' at frame ' + s); });
    }
    prev = now;
  }
  assert.ok(d.uniforms.uNxPow.value.every(function (v) { return v === 0; }), 'the exit did not run out to cold');
});

test('the Image pass adds no grain of its own (the page\'s grain keeps black black)', function () {
  assert.ok(!/hash21\(fragCoord/.test(IMAGE), 'a grain of its own');
  // and the move's uniforms scale the tubes' light (exactly 1 at rest)
  for (const name of ['uNxPow', 'uNxFill', 'uNxRoom']) assert.ok(IMAGE.indexOf(name) >= 0, name + ' is not read');
});

test('the equations fade in once decoded, on every visit (no pop in its own entrance)', function () {
  // the kit starts iFrame at 0 on every visit and the picture is ready at frame 18: from there a ramp, exactly 1
  // from frame 42 (the usual picture)
  const body = IMAGE.slice(IMAGE.indexOf('vec3 eqLayer('), IMAGE.indexOf('// ---- Aphex: eye candy'));
  assert.ok(/if\(iFrame<18\) return vec3\(0\);\s*\n(\s*\/\/.*\n)*\s*amp\*=min\(float\(iFrame-18\)\/24\.0,1\.0\);/.test(body), 'no fade-in after the decode');
});

// ---- Gate round 1 (PR 71) ----

// The class (finding 1): a drop that meets Nixie is either its own drop entrance or a drop on its screen, and that is
// decided from the frame (own, moment 'drop', no exit). On its own drop entrance the move alone says what each cathode
// does (all strike on the kick, each lands inside the beat and stays on its letter): the driver's drop scramble, which
// runs on seconds and flashes as it lands, must not run under it or after it. On screen at rest the scramble plays as
// it always did; leaving on a drop (its move carried out), it goes on where a tube is lit.

/**
 * The page's own Director in a rehearsal of a drop (?look=drop: the page's own rules keep the show through a drop): a
 * rest show on screen, then on a phrase line (beat 16) a drop, on which Nixie arrives with its own drop entrance, and
 * 3.5 beats more. Every frame Nixie is drawn, `look` gets the frame
 * the Director filled, the driver, and a twin driver fed the same frames with the drop not heard.
 */
function dropInto(bpm: number, look: (f: Frame, d: NixieDriver, twin: NixieDriver) => void): void {
  const d = new NixieDriver(), twin = new NixieDriver();
  let fault: unknown = null; // the Director catches what a show throws (and marks it broken): kept, thrown after
  const nx: Scene = {
    name: 'Nixie', kind: 'both', moves: MOVES, scene: null as never, camera: null as never, bloom: d.bloom,
    enter: function () { d.enter(); twin.enter(); },
    update: function (f: Frame) {
      d.update(f);
      twin.update(Object.assign({}, f, { audio: Object.assign({}, f.audio, { onDrop: false }) }));
      try { look(f, d, twin); } catch (e) { if (!fault) fault = e; }
    },
    resize: function () { /* */ },
  };
  const rest: Scene = { name: 'Rest', kind: 'break', scene: null as never, camera: null as never, bloom: 1,
    enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
  // the Director picks shows with Math.random: held at 0 while it is made, so the rest show (first) opens the set
  const random = Math.random;
  Math.random = function () { return 0; };
  let dir: Director;
  try { dir = new Director([rest, nx], 0, 1); } finally { Math.random = random; }
  assert.equal(dir.cur.scene, rest, 'the rest show opens the set');
  dir.rehearse('drop', [rest, nx]);
  const a = audio();
  a.bpm = bpm;
  const spb = 60 / bpm;
  let t = 0, last = -1, dropped = false;
  while (t < 19.5 * spb) {
    t += 1 / 60;
    const bp = t / spb, bi = Math.floor(bp);
    const drop = !dropped && bi >= 16;
    if (drop) dropped = true;
    a.time = t; a.dt = 1 / 60; a.beatPos = bp; a.beatIndex = bi; a.beatPhase = bp - bi; a.beatInBar = bi % 4;
    a.barPhase = (bi % 4 + a.beatPhase) / 4;
    a.onBeat = bi !== last; a.onBar = a.onBeat && bi % 4 === 0; a.onPhrase = a.onBeat && bi % 16 === 0; last = bi;
    a.breakdown = !dropped; a.intensity = dropped ? 1 : 0.15; a.kick = dropped ? Math.exp(-a.beatPhase * 8) : 0;
    a.onDrop = drop; a.dropFlash = drop ? 1 : a.dropFlash * Math.exp(-(1 / 60) / 0.7);
    if (drop) assert.equal(dir.cur.scene, rest, 'the rest show is on screen at the drop');
    dir.update(a);
    dir.drawSeen(a, function () { /* */ });
  }
  if (fault) throw fault;
}

/** A driver through `seconds` of frames from mid-bar (no beat roll due), the drop heard on the first; `shape` makes each frame. */
function dropOn(seconds: number, shape: (f: Frame, s: number) => Frame, look: (f: Frame, d: NixieDriver, s: number) => void): void {
  const d = new NixieDriver();
  const a = audio();
  a.intensity = 1;
  const f = frame(a);
  const spb = 60 / 126;
  for (let s = 0; s / 60 < seconds; s++) {
    const bp = 4.5 + (s / 60) / spb; // bar 1, past its one: no roll of the beat's is due before beat 8
    a.beatPos = bp; a.beatIndex = Math.floor(bp); a.beatPhase = bp - a.beatIndex; a.beatInBar = a.beatIndex % 4;
    a.onDrop = s === 0; a.dropFlash = s === 0 ? 1 : a.dropFlash * Math.exp(-(1 / 60) / 0.7);
    f.t = s / 60; f.beats = bp; f.travel = bp;
    const g = shape(f, s);
    d.update(g);
    look(g, d, s);
  }
}

const DROPS: Array<[string, number, 'entrance' | 'rest' | 'leaving']> = [
  ['its own drop entrance, the drop on its first frame (the page\'s Director)', 120, 'entrance'],
  ['its own drop entrance, the drop on its first frame (the page\'s Director)', 126, 'entrance'],
  ['its own drop entrance, the drop on its first frame (the page\'s Director)', 140, 'entrance'],
  ['its own drop entrance, the drop on its first frame (the page\'s Director)', 174, 'entrance'],
  ['a drop while it is on screen at rest: the scramble as it always was', 126, 'rest'],
  ['a drop that cuts into its own exit at a phrase: the scramble goes on where a tube is lit', 126, 'leaving'],
];
for (const [name, bpm, kind] of DROPS) {
  test('a drop meets Nixie: ' + name + (kind === 'entrance' ? ', at ' + bpm + ' BPM' : ''), function () {
    const tp: TubePower = { pow: 0, fill: 0, roll: false, hit: 0, on: false };
    if (kind === 'entrance') {
      let n = 0, moved = 0, after = 0;
      dropInto(bpm, function (f, d, twin) {
        const at = 'frame ' + n + ' (' + (f.own ? f.moment + ' entrance, arrive ' + f.arrive.toFixed(3) : 'at rest') + ')';
        if (n++ === 0) assert.ok(f.audio.onDrop && f.own && f.moment === 'drop' && !(f.exit > 0), 'its first frame is not its own drop entrance with the drop on it');
        // the drop's own reaction adds nothing: every uniform is the twin's that never heard the drop
        assert.equal(snap(d), snap(twin), at + ': the driver\'s drop scramble runs on its own drop entrance');
        const moving = f.own && f.moment === 'drop' && f.arrive < 1;
        if (moving) moved++; else after++;
        for (let i = 0; i < 5; i++) {
          const r = d.uniforms.uNxRoll.value[i];
          // in the move, a tube rolls exactly when the move rolls it; after it, every tube stays on its letter
          const want = moving ? tubePower('slam', f.arrive, i, f.t, tp).roll : false;
          assert.equal(r >= 0, want, at + ': tube ' + i + (want ? ' does not roll' : ' rolls'));
        }
      });
      assert.ok(moved >= 15 && after >= 30, 'the entrance was seen for ' + moved + ' frames, the beats after for ' + after);
    } else if (kind === 'rest') {
      // all five scramble on the drop; tube i lands at 0.45 + 0.07 i s, flashing as it lands
      dropOn(1.2, function (f) { return Object.assign({}, f, AT_REST); }, function (f, d) {
        for (let i = 0; i < 5; i++) {
          const left = 0.45 + i * 0.07 - f.t;
          if (left > 1e-9) assert.ok(d.uniforms.uNxRoll.value[i] >= 0, 'tube ' + i + ' is not scrambling at ' + f.t.toFixed(3) + ' s');
          else assert.ok(d.uniforms.uNxRoll.value[i] < 0, 'tube ' + i + ' still scrambles at ' + f.t.toFixed(3) + ' s');
          if (left <= 1e-9 && left > -1 / 60 + 1e-9) assert.equal(d.uniforms.uNxHit.value[i], 1, 'tube ' + i + ' lands without its flash');
        }
      });
    } else {
      // the exit at a phrase, 30% gone when the drop cuts in, runs out over the drop's beat
      const spb = 60 / bpm, frames = Math.round(spb * 60);
      dropOn(spb, function (f, s) { return own(f, true, 0.3 + 0.7 * Math.min(1, s / frames), 'phrase', 4); }, function (f, d) {
        for (let i = 0; i < 5; i++) {
          const p = tubePower('scramble', 1 - f.exit, i, f.t, tp);
          const want = p.roll || (p.on && f.t < 0.45 + i * 0.07);
          assert.equal(d.uniforms.uNxRoll.value[i] >= 0, want, 'tube ' + i + ' at exit ' + f.exit.toFixed(3) + (want ? ' does not roll' : ' rolls'));
        }
      });
    }
  });
}

/** The top-level factors of a GLSL product (`a*(b+c)*d` gives a, (b+c), d). */
function factors(e: string): string[] {
  const out: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < e.length; i++) {
    const c = e[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === '*' && depth === 0) { out.push(e.slice(start, i).trim()); start = i + 1; }
  }
  out.push(e.slice(start).trim());
  return out;
}

// The class (finding 2): what a cold tube shows. Its lights laid over what is under it with mix() (the hot wire round
// the cathode, the decimal point) go with the tube's power: their colour has the power in it (flick or pw), so their
// weight must too, else a cold tube (power 0) mixes toward black at full weight and its dark metal letter and the
// cathode stack behind it are painted out in black. And its own letter cathode stays behind any digit rolling in
// front of it, so the dark metal plate never goes off or on in one frame as a roll starts or ends near no power
// (gate r2's minor). Exactly the usual picture at rest (the power and the plate's glow are exactly 1 there).
const LIGHTS: Array<[string, string]> = [
  ['the hot wire\'s glow round the cathode', 'vec3(1.0,0.42,0.08)*flick'],
  ['the hot wire itself', 'vec3(1.0,0.74,0.40)*flick'],
  ['the decimal point', 'vec3(1.0,0.74,0.40)*(0.25+0.9*on)*pw'],
];
/** The body of the first `head{ ... }` block in src ('' when there is none). */
function block(src: string, head: string): string {
  const at = src.indexOf(head);
  if (at < 0) return '';
  const open = src.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open + 1, i);
  }
  return '';
}
const PLATE = 'vec3(0.075,0.062,0.055)'; // the cold plate's dark metal
const COLD: Array<[string, (tube: string, lights: string[][]) => string | null]> = LIGHTS.map(function ([name, colour]) {
  return [name + ' is weighted by the power', function (tube: string, lights: string[][]) {
    const a = lights.filter(function (x) { return x[1] === colour; })[0];
    return factors(a[2]).indexOf('pw') >= 0 ? null : 'mix(' + a.join(', ') + ') paints a cold tube black';
  }] as [string, (tube: string, lights: string[][]) => string | null];
}).concat([
  ['its dark metal letter stays behind a rolling digit', function (tube: string) {
    const lit = block(tube, 'if(lit)'), letter = block(lit, 'if(n>=10)');
    return lit.indexOf(PLATE) >= 0 && letter.indexOf(PLATE) < 0 ? null : 'the plate is drawn only while the letter is lit (it goes off as a roll starts)';
  }],
]);
test('a cold tube shows what is under its lights, and its letter behind a rolling digit', function () {
  const tube = IMAGE.slice(IMAGE.indexOf('vec3 tube('), IMAGE.indexOf('// handwritten equations'));
  const lights = calls(tube, 'mix').filter(function (a) {
    return a.length === 3 && factors(a[1]).some(function (x) { return x === 'flick' || x === 'pw'; });
  });
  assert.deepEqual(lights.map(function (a) { return a[1]; }), LIGHTS.map(function (l) { return l[1]; }), 'the scan finds the tube\'s lights');
  assert.ok(block(tube, 'if(lit)').length > 0 && block(block(tube, 'if(lit)'), 'if(n>=10)').length > 0, 'the scan finds the lit cathode and its letter');
  for (const [name, check] of COLD) {
    const why = check(tube, lights);
    assert.equal(why, null, name + ': ' + why);
  }
});
