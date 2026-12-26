// Iso City: the city's plan, its story chapter by chapter, and what every show promises: it never throws and keeps
// every number finite whatever the page feeds it, any chapter can follow any other and can be held for minutes, what
// moves on the beat follows the music's clock, and its own exit and entrance leave no trace.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { AT_REST, Frame, Moment } from '../src/visualizer/scene';
import { CITY, dropWave, IsoCity, onRoof, planCity, RANGE, TOYS } from '../src/visualizer/scenes/iso-city';
import { Packed } from '../src/visualizer/stock';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';

// ---------------------------------------------------------------------------------------------------------------
// The shaders
// ---------------------------------------------------------------------------------------------------------------
function materials(s: IsoCity): THREE.ShaderMaterial[] {
  const out = new Set<THREE.ShaderMaterial>();
  [s.scene as THREE.Object3D].concat(s.passScenes()).forEach(function (g) {
    g.traverse(function (o) { const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined; if (m) out.add(m); });
  });
  return Array.from(out);
}
function bare(src: string): string { return src.replace(/\/\/[^\n]*/g, ''); }

/** Each call of a built-in, with its argument list (balanced parentheses). */
function calls(src: string, name: string): string[][] {
  const out: string[][] = [];
  const re = new RegExp('\\b' + name + '\\s*\\(', 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let depth = 1, i = m.index + m[0].length, cur = '';
    const args: string[] = [];
    for (; i < src.length && depth > 0; i++) {
      const c = src[i];
      if (c === '(') depth++;
      if (c === ')') depth--;
      if (depth === 1 && c === ',') { args.push(cur.trim()); cur = ''; continue; }
      if (depth > 0) cur += c;
    }
    args.push(cur.trim());
    out.push(args);
  }
  return out;
}
/** Do the first two arguments fail to rise? Names in them are set to positive values (they are widths and scales). */
function descending(a: string[]): boolean {
  if (/^float /.test(a[0]) || (a[0] === 'lo' && a[1] === 'hi')) return false; // sdown's own declaration and body
  return [1, 0.37, 2.5].some(function (x) {
    const val = function (e: string): number { return Function('max', 'return (' + e.replace(/\bmax\b/g, '#').replace(/[A-Za-z_][\w.]*/g, String(x)).replace(/#/g, 'max') + ');')(Math.max) as number; };
    try { return !(val(a[0]) < val(a[1])); } catch (e) { return true; }
  });
}
const UNDEFINED_USES: Array<{ name: string; bad: (args: string[]) => boolean; why: string }> = [
  { name: 'smoothstep', bad: descending, why: 'edge0 >= edge1' },
  { name: 'sdown', bad: descending, why: 'lo >= hi (sdown(lo, hi, x) falls from 1 at lo to 0 at hi)' },
  { name: 'pow', bad: function (a) { return !/^(max|abs|clamp|exp)\(/.test(a[0]); }, why: 'base can be negative' },
  { name: 'normalize', bad: function (a) { return !/^(vNs|vNw|uSunDir - uView|vec3\(normal\.x, .*, normal\.z\)|vec3\(cos\(a\) \* lean, 1\.0, sin\(a\) \* lean\))$/.test(a[0]); }, why: 'argument can be zero' },
];

test('Iso City: no GLSL built-in is used where GLSL ES leaves its result undefined', function () {
  const own = materials(new IsoCity());
  assert.ok(own.length >= 10, 'found the materials: ' + own.length);
  for (const m of own) for (const src of [m.vertexShader, m.fragmentShader].map(bare)) for (const rule of UNDEFINED_USES) {
    for (const args of calls(src.slice(src.indexOf('vec3 pal(')), rule.name)) assert.ok(!rule.bad(args), rule.name + '(' + args.join(', ') + '): ' + rule.why);
  }
});

test('Iso City: every uniform a shader declares is fed', function () {
  for (const m of materials(new IsoCity())) for (const src of [m.vertexShader, m.fragmentShader].map(bare)) {
    const re = /uniform\s+\w+\s+([^;]+);/g;
    let d: RegExpExecArray | null;
    while ((d = re.exec(src))) for (const n of d[1].split(',').map(function (x) { return x.trim().replace(/\[.*$/, ''); })) assert.ok(n in m.uniforms, n + ' is declared and not fed');
  }
});

// ---------------------------------------------------------------------------------------------------------------
// The city's plan
// ---------------------------------------------------------------------------------------------------------------
test('Iso City: the plan is the same city every night, finite, and stands on its blocks', function () {
  const p = planCity(), q = planCity();
  assert.deepEqual(p, q);
  assert.ok(p.buildings.length > 600 && p.buildings.length <= 2048, 'buildings: ' + p.buildings.length);
  for (const part of [p.boxes, p.tubes]) {
    const n = part.lot.length / 4;
    assert.ok(n > 1000);
    for (const a of [part.lot, part.box, part.y, part.sty]) { assert.equal(a.length, n * 4); assert.ok(a.every(Number.isFinite)); }
  }
  for (const b of p.buildings) {
    assert.ok(b.x > 0 && b.x < CITY && b.z > 0 && b.z < CITY, 'in the tile');
    assert.ok(b.h > 0.2 && b.h < 6, 'height ' + b.h);
    if (b.h === 1 && b.climb === 0) continue; // a park, or a piece of the monorail over its avenue
    for (const c of [b.x, b.z]) { const s = Math.abs(((c + 2.5) % 5) - 2.5); assert.ok(s >= 0.5, 'its middle is not in a street: ' + c); }
  }
  const lots = p.lots;
  for (let i = 0; i < lots.length; i += 4) {
    const lx = (i / 4) % 48, lz = Math.floor(i / 4 / 48), b = p.buildings[lots[i]];
    assert.equal(Math.floor(b.x / 5), Math.floor(lx / 4)); assert.equal(Math.floor(b.z / 5), Math.floor(lz / 4)); // its own block's
  }
});

// ---------------------------------------------------------------------------------------------------------------
// A track to play it
// ---------------------------------------------------------------------------------------------------------------
const colors = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.3, 0.5, 0.7), c: new THREE.Color(0, 0, 0) };
function audio(o: Partial<AudioFrame>): AudioFrame {
  return Object.assign({
    time: 0, dt: 1 / 60, bpm: 126, beatPos: 0, beatPhase: 0, beatIndex: 0, beatInBar: 0, barPhase: 0,
    beat: 0, kick: 0, bass: 0, mid: 0, high: 0, level: 0, intensity: 0.8, dropFlash: 0, micState: 'live',
    hasSignal: true, locked: true, confidence: 1, breakdown: false, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false,
  } as AudioFrame, o);
}
/** The music at `beat`, with the kick in or out. */
function clock(bpm: number, beat: number, dt: number, quiet: boolean): AudioFrame {
  const bi = Math.floor(beat), ph = beat - bi;
  return audio({ time: beat * 60 / bpm, dt, bpm, beatPos: beat, beatPhase: ph, beatIndex: bi, beatInBar: ((bi % 4) + 4) % 4,
    barPhase: (((bi % 4) + 4) % 4 + ph) / 4, beat: Math.exp(-ph * 5), breakdown: quiet, intensity: quiet ? 0.15 : 0.9, onKick: !quiet && ph < dt * bpm / 60 });
}
function tell(chapter: Chapter, beatsIn: number, length: number, more: Partial<Story> = {}): Story {
  return Object.assign({}, STORY_AT_REST, { chapter, beatsIn, p: Math.min(1, beatsIn / length), drops: chapter === 'drop' || chapter === 'peak' || chapter === 'outro' ? 1 : 0 }, more);
}
/** An Iso City entered over a fixed place (enter() picks one of a few). */
function city(): IsoCity {
  const r = Math.random;
  Math.random = function () { return 0; };
  try { const s = new IsoCity(); s.resize(1920, 1080); s.enter(); return s; } finally { Math.random = r; }
}
/** Plays `beats` of a chapter from `from`, 60 frames a second; `each` sees every frame. */
function play(s: IsoCity, chapter: Chapter, from: number, beats: number, o: { length?: number; bpm?: number; dt?: number; change?: (beatsIn: number) => Partial<Frame>; each?: (beatsIn: number, f: Frame) => void; more?: Partial<Story>; variant?: number } = {}): number {
  const bpm = o.bpm || 140, dt = o.dt || 1 / 60, per = dt * bpm / 60;
  const n = Math.round(beats / per);
  for (let i = 0; i < n; i++) {
    const at = i * per, beat = from + at;
    const f = Object.assign({ audio: clock(bpm, beat, dt, chapter === 'breakdown'), t: beat * 60 / bpm, beats: beat, travel: beat * 0.9, dt, colors,
      variant: o.variant === undefined ? 0 : o.variant, story: tell(chapter, at, o.length || beats, Object.assign({ entered: i === 0 }, o.more)) }, AT_REST, o.change ? o.change(at) : {}) as Frame;
    s.update(f);
    if (o.each) o.each(at, f);
  }
  return from + n * per;
}
/** Every number the shaders read, by uniform (and the camera). */
function read(s: IsoCity): Record<string, number[]> {
  const out: Record<string, number[]> = { state: Array.from(s.state), camera: s.camera.matrixWorld.toArray().concat(s.camera.projectionMatrix.toArray()) };
  const flat = function (v: unknown): number[] {
    if (typeof v === 'number') return [v];
    if (Array.isArray(v)) return ([] as number[]).concat.apply([], v.map(flat));
    if (v && typeof (v as { toArray?: unknown }).toArray === 'function') return (v as { toArray(): number[] }).toArray();
    return [];
  };
  for (const k of Object.keys(s.u)) out[k] = flat((s.u as Record<string, { value: unknown }>)[k].value);
  return out;
}
function finite(s: IsoCity, what: string): void {
  const u = read(s);
  for (const k of Object.keys(u)) { const bad = u[k].findIndex(function (x) { return !Number.isFinite(x); }); assert.ok(bad < 0, what + ': ' + k + '[' + bad + '] is ' + u[k][bad]); }
}
const B = planCity().buildings;
function heights(s: IsoCity): number[] { return B.map(function (_, i) { return s.state[i * 4]; }); }
function channel(s: IsoCity, c: number): number[] { return B.map(function (_, i) { return s.state[i * 4 + c]; }); }
function mean(a: number[]): number { return a.reduce(function (x, y) { return x + y; }, 0) / a.length; }
/** Which buildings have any of their axis in the picture. */
function inPicture(s: IsoCity): boolean[] {
  const cam = s.camera, R = new THREE.Vector3(), U = new THREE.Vector3(), F = new THREE.Vector3(), t = s.u.uTile.value;
  cam.matrixWorld.extractBasis(R, U, F);
  return B.map(function (b, i) {
    const w = function (d: number): number { return d - CITY * Math.floor(d / CITY + 0.5); };
    const dx = w(b.x - t.x), dz = w(b.z - t.y), x = dx * R.x + dz * R.z, y = dx * U.x + dz * U.z;
    return Math.abs(x) < cam.right && y < cam.top && y + s.state[i * 4] * U.y > cam.bottom;
  });
}
/** The logo's width as a share of the picture's. */
function logoShare(s: IsoCity): number { return 2 * s.u.uShip.value.w / (s.camera.right - s.camera.left); }

// ---------------------------------------------------------------------------------------------------------------
// Whatever the page feeds it
// ---------------------------------------------------------------------------------------------------------------
interface Row { name: string; frames: Array<{ a: Partial<AudioFrame>; travel: number; beats: number; variant: number; dt: number }> }
const ROWS: Row[] = [
  { name: 'no audio at all: bpm 0, dt 0, intensity 0', frames: Array.from({ length: 5 }, function () { return { a: { bpm: 0, dt: 0, intensity: 0, hasSignal: false }, travel: 0, beats: 0, variant: 0, dt: 0 }; }) },
  { name: 'a long stall (dt 0.5), after hours of phrases', frames: Array.from({ length: 5 }, function (_, i) { return { a: { intensity: 0.1, dt: 0.5, beatPos: i }, travel: i * 0.2, beats: i, variant: 1e6 + i, dt: 0.5 }; }) },
  { name: 'the journey starts again from a small number', frames: [4095.5, 4095.8, 0.1, 0.4].map(function (tr, i) { return { a: { onKick: i === 2, kick: 1, beat: 1, beatPos: tr }, travel: tr, beats: 100 + i, variant: 3, dt: 1 / 60 }; }) },
  { name: 'beats far past the 64-beat wrap, and before 0', frames: [1e7 + 0.37, 1e7 + 1.37, -3.2, -2.9].map(function (b, i) { return { a: { onDrop: i === 2, dropFlash: 1, beatPos: b, beatPhase: 0.37 }, travel: i, beats: i, variant: 7, dt: 1 / 60 }; }) },
];
for (const row of ROWS) test('Iso City, every chapter: ' + row.name, function () {
  for (const ch of CHAPTERS) {
    const s = city();
    s.resize(0, 0);
    row.frames.forEach(function (fr, i) {
      s.update(Object.assign({ audio: audio(fr.a), t: fr.beats / 2, beats: fr.beats, travel: fr.travel, dt: fr.dt, colors, variant: fr.variant, story: tell(ch, i, 4) }, AT_REST));
      finite(s, ch);
      assert.ok(s.u.uClock.value >= 0 && s.u.uClock.value < 64, 'the beat mod 64: ' + s.u.uClock.value);
      assert.ok(s.u.uTile.value.x >= 0 && s.u.uTile.value.x <= RANGE, 'the view stays in its range');
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Any chapter after any other, at any moment
// ---------------------------------------------------------------------------------------------------------------
for (const from of CHAPTERS) test('Iso City: any chapter can follow ' + from + ', with no jump of the city or the logo', function () {
  for (const to of CHAPTERS) {
    const s = city();
    let beat = play(s, from, 16.3, 6, { length: 32 });
    let h = heights(s), share = logoShare(s), worst = 0, step = 0;
    beat = play(s, to, beat, 10, { length: 32, each: function () {
      const now = heights(s);
      for (let i = 0; i < now.length; i++) worst = Math.max(worst, Math.abs(now[i] - h[i]));
      step = Math.max(step, Math.abs(logoShare(s) - share));
      h = now; share = logoShare(s);
    } });
    finite(s, from + ' to ' + to);
    assert.ok(worst < 1.6, from + ' to ' + to + ': a building moved ' + worst.toFixed(2) + ' in one frame');
    assert.ok(step < 0.14, from + ' to ' + to + ': the logo changed by ' + step.toFixed(3) + ' of the picture in one frame');
  }
});

test('Iso City: every chapter can be held for four minutes, and something moves on every beat', function () {
  for (const ch of CHAPTERS) {
    const s = city();
    let rings = 0, last = 99, big = 0;
    play(s, ch, 4, 560, { length: 32, dt: 1 / 20, each: function () { // held far past its length: p stays at 1
      const r = s.u.uWaveA.value.z;
      if (r < last) rings++;
      last = r; big = Math.max(big, Math.max.apply(null, heights(s)));
    } });
    finite(s, ch);
    assert.ok(big < 14.5, ch + ': no tower reaches the logo or the shells: ' + big);
    assert.ok(Math.max.apply(null, heights(s)) > 0.5, ch + ': there is a city');
    if (ch !== 'breakdown') assert.ok(rings > 540, ch + ': a ring on every beat, ' + rings + ' of 560');
    else assert.ok(rings <= 2, 'a breakdown has no kick to show');
  }
});

// ---------------------------------------------------------------------------------------------------------------
// The story
// ---------------------------------------------------------------------------------------------------------------
test('Iso City, intro: from bare ground, blocks push up on the beat, more and more, out from the middle', function () {
  const s = city();
  const counts: number[] = [];
  let moved = 0, target = 0;
  play(s, 'intro', 0, 32, { each: function (at) {
    const g = (s as unknown as { grown: number }).grown;
    if (g !== target) { if (at % 1 > 0.05 && at % 1 < 0.95) moved++; target = g; }
    if (at % 8 < 0.03) counts.push(heights(s).filter(function (h) { return h > 0.1; }).length);
  } });
  counts.push(heights(s).filter(function (h) { return h > 0.1; }).length);
  assert.equal(moved, 0, 'blocks start only on a beat');
  assert.ok(counts[0] <= 4, 'it begins on bare ground: ' + counts);
  for (let i = 1; i < counts.length; i++) assert.ok(counts[i] > counts[i - 1], 'the city grows: ' + counts);
  assert.ok(counts[counts.length - 1] < B.length * 0.75, 'and it is a small city still: ' + counts);
});

test('Iso City, breakdown: night falls, the windows light up, the logo comes down on a square kept clear', function () {
  const s = city();
  let beat = play(s, 'groove', 0, 8);
  const day = mean(channel(s, 1)), up = s.u.uShip.value.y;
  beat = play(s, 'breakdown', beat, 32, { length: 64 });
  const mid = mean(channel(s, 1));
  beat = play(s, 'breakdown', beat, 32, { length: 64, more: { p: 1, beatsIn: 64 } });
  const late = mean(channel(s, 1));
  assert.ok(day < mid && mid < late && late > 0.3, 'windows: ' + [day, mid, late].join(', '));
  assert.ok(s.u.uMood.value.x > 0.95, 'it is night');
  assert.ok(s.u.uShip.value.y < 1.2 && up > 6, 'the logo is down: ' + s.u.uShip.value.y);
  assert.ok(logoShare(s) < 0.45, 'and small');
});

test('Iso City, build: the towers climb on every bar, and never stand between the camera and the logo', function () {
  for (const variant of [0, 1, 2, 5]) {
    const s = city();
    let beat = play(s, 'breakdown', 0, 24, { variant });
    const bars: number[] = [];
    let hidden = 0;
    beat = play(s, 'build', beat, 32, { variant, each: function (at) {
      if (at % 4 > 3.95 && at % 4 < 3.99) bars.push(mean(heights(s)));
      if (at < 1) return;
      // each building's roof line against the letters lying on the square, as the camera sees them
      const cam = s.camera, R = new THREE.Vector3(), U = new THREE.Vector3(), F = new THREE.Vector3();
      cam.matrixWorld.extractBasis(R, U, F);
      const ship = s.u.uShip.value, sq = s.u.uSquareB.value, deep = s.u.uSquareD.value * 0.8;
      if (Math.round(at * 25) % 25 !== 0) return;
      for (let i = 0; i < B.length; i++) {
        const w = function (d: number): number { return d - CITY * Math.floor(d / CITY + 0.5); };
        const dx = w(B[i].x - ship.x), dz = w(B[i].z - ship.z), roof = s.state[i * 4], h = roof + 0.7 * B[i].top * Math.min(1, roof * 2.5); // (and its chimneys, but for the thin tips)
        if (roof < 0.05) continue;
        const front = (dx * F.x + dz * F.z) / Math.hypot(F.x, F.z);
        if (front < 0) continue;
        // its roof covers the ground this far behind it; is a letter there?
        const back = h / Math.tan(Math.asin(-F.y * -1));
        for (let k = 0; k <= 8; k++) {
          const q = back * k / 8, px = dx - F.x / Math.hypot(F.x, F.z) * q, pz = dz - F.z / Math.hypot(F.x, F.z) * q;
          if (Math.abs(px * sq.x + pz * sq.y) < ship.w * 0.96 && Math.abs(-px * sq.y + pz * sq.x) < deep * 0.9) { hidden++; break; }
        }
      }
    } });
    for (let i = 1; i < bars.length; i++) assert.ok(bars[i] > bars[i - 1] * 1.005, 'bar ' + i + ' stands higher: ' + bars.map(function (x) { return x.toFixed(2); }));
    assert.ok(bars[bars.length - 1] > bars[0] * 1.3, 'the city has grown: ' + bars);
    assert.equal(hidden, 0, 'variant ' + variant + ': a building stood before the logo');
  }
});

test('Iso City, drop: the logo is as wide as the city through it, and after the flash the wave turns every roof, a step a beat', function () {
  const s = city();
  let beat = play(s, 'build', 0, 16);
  assert.ok(mean(channel(s, 2)) < 0.02, 'no neon before the drop');
  let least = 1, mostUp = 0;
  const turned: number[] = [];
  beat = play(s, 'drop', beat, 16, { each: function (at) {
    if (at > 1) { least = Math.min(least, logoShare(s)); mostUp = Math.max(mostUp, logoShare(s)); }
    const n = channel(s, 2).filter(function (x) { return x > 0.5; }).length / B.length;
    if (at < 0.95) { assert.ok(n < 0.01, 'the roofs wait for the flash to go: ' + n); assert.ok(Math.max.apply(null, channel(s, 1)) < 0.1, 'and the city is dark'); }
    if (at % 1 < 0.03) turned.push(s.state.filter(function (_, k) { return k % 4 === 1; }).filter(function (x) { return x > 0.12; }).length);
  } });
  for (let i = 2; i < 7; i++) assert.ok(turned[i] > turned[i - 1], 'the lights come back beat by beat: ' + turned);
  assert.ok(least > 0.78 && mostUp < 1.06, 'the logo holds: ' + least + ' to ' + mostUp);
  play(s, 'peak', beat, 24, { length: 64 });
  assert.ok(logoShare(s) < 0.5, 'and goes back to an airship after it');
  const party = channel(s, 3), neon = channel(s, 2);
  assert.ok(party.every(function (x) { return x > 0.3; }), 'the party is on every roof');
  const lead = neon.filter(function (x) { return x > 0.9; }).length / B.length;
  assert.ok(lead > 0.2 && lead < 0.4, 'and a few roofs lead it: ' + lead);
});

test('Iso City: the logo is in the picture on every frame of its way down and up', function () {
  for (const variant of [0, 1, 2, 3]) {
    const s = city();
    const inside = function (at: number): void { // its middle, as a share of the picture's half height and half width
      const m = s.u.uShipAt.value, asp = s.camera.right / s.camera.top;
      assert.ok(Math.abs(m.y) < 0.36 && Math.abs(m.x) + logoShare(s) * asp / 2 < asp / 2 * 1.08, 'at ' + at.toFixed(2) + ': ' + m.x.toFixed(2) + ', ' + m.y.toFixed(2) + ' as wide as ' + logoShare(s).toFixed(2));
    };
    let beat = play(s, 'groove', 0, 8, { variant, each: inside });
    beat = play(s, 'breakdown', beat, 24, { variant, each: inside });
    beat = play(s, 'build', beat, 16, { variant, each: inside });
    beat = play(s, 'drop', beat, 16, { variant, each: inside });
    play(s, 'peak', beat, 16, { variant: variant + 1, each: inside });
  }
});

test('Iso City: letters that fill the picture stay under the page\'s bloom, and lit windows are not torn into colours; the drop\'s first beat blazes', function () {
  // where the page's bloom begins, from the page itself
  const page = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'visualizer', 'main.ts'), 'utf8');
  const begins = Number((/new UnrealBloomPass\(.*, ([\d.]+)\);/.exec(page) || [])[1]);
  assert.ok(begins > 0.5 && begins < 1, 'found the threshold: ' + begins);
  const s = city();
  let last = [s.u.uCap.value, s.split];
  const smooth = function (at: number, f: Frame): void { // only the drop's first beat, as the logo shoots up, may be fast
    const now = [s.u.uCap.value, s.split];
    if (at > 0 && !(f.story.chapter === 'drop' && at < 1)) assert.ok(Math.abs(Math.log(now[0] / last[0])) < 0.25 && Math.abs(now[1] - last[1]) < 0.12, f.story.chapter + ' at beat ' + at.toFixed(2) + ': ' + last + ' to ' + now + ' in one frame');
    last = now;
  };
  let beat = play(s, 'groove', 0, 6, { each: smooth });
  assert.ok(s.u.uCap.value > 3 && s.split > 0.45 && s.split < 0.55, 'by day the small toys are not torn into colours either: split ' + s.split);
  beat = play(s, 'build', beat, 16, { each: smooth });
  assert.ok(s.u.uCap.value > 3 && s.split < 0.5, 'the night of the build: split ' + s.split);
  beat = play(s, 'drop', beat, 16, { each: function (at, f) {
    smooth(at, f);
    if (at < 0.9) assert.ok(s.u.uCap.value > 3 && s.split > 0.999, 'the drop hits in full: ' + s.u.uCap.value + ', ' + s.split);
    if (at > 3) assert.ok(s.u.uCap.value < begins && s.split < 0.5, 'at beat ' + at.toFixed(1) + ' of the drop the letters may have ' + s.u.uCap.value.toFixed(2) + ' of light, split ' + s.split);
  } });
  play(s, 'peak', beat, 16, { each: smooth });
  assert.ok(s.u.uCap.value > 3 && s.split < 0.5, 'a small logo glows again at the party: ' + s.u.uCap.value);
});

test('Iso City: a scene that comes in in the middle of a chapter has its windows lit on its first frame, late in a drop too', function () {
  const start = function (ch: Chapter, at: number): number[] { // the windows on the first frame, and half a beat on
    const s = city(), seen: number[] = [];
    play(s, ch, 100, 0.5, { change: function (x) { return { story: tell(ch, at + x, 16) }; }, each: function () { seen.push(mean(channel(s, 1))); } });
    return [seen[0], seen[seen.length - 1]];
  };
  for (const [ch, at] of [['drop', 9.2], ['drop', 11.6], ['drop', 12.1], ['drop', 13.7], ['drop', 15.4], ['peak', 3.2], ['groove', 5.1]] as Array<[Chapter, number]>) {
    const [first, soon] = start(ch, at);
    assert.ok(first > 0.03 && Math.abs(first - soon) < 0.1 * soon, ch + ' from beat ' + at + ': ' + first.toFixed(3) + ' on the first frame, ' + soon.toFixed(3) + ' half a beat on');
  }
});

test('Iso City, outro: the windows go dark street by street, and never all of them', function () {
  const s = city();
  let beat = play(s, 'peak', 0, 8);
  const lit = function (): number { return channel(s, 1).filter(function (x) { return x > 0.12; }).length; };
  const seen: number[] = [];
  beat = play(s, 'outro', beat, 48, { each: function (at) { if (at > 8 && at % 8 < 0.03) seen.push(lit()); } });
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i] < seen[i - 1], 'fewer windows: ' + seen);
  play(s, 'outro', beat, 200, { length: 48, more: { p: 1, beatsIn: 300 } });
  assert.ok(channel(s, 1).every(function (x) { return x > 0.02; }), 'every house keeps a lamp');
  // street by street: half way through, the houses of a street are all dark or all lit
  const t = city();
  play(t, 'outro', play(t, 'peak', 0, 8), 20, { length: 48 });
  const mix: Record<number, boolean[]> = {};
  B.forEach(function (b, i) { (mix[b.street] = mix[b.street] || []).push(t.state[i * 4 + 1] < 0.1); });
  const streets = Object.keys(mix).map(function (k) { const d = mix[+k].filter(Boolean).length / mix[+k].length; return d; });
  assert.equal(streets.length, 24);
  assert.ok(streets.filter(function (d) { return d > 0.95 || d < 0.05; }).length >= 22, 'whole streets: ' + streets.map(function (d) { return d.toFixed(2); }));
  assert.ok(streets.some(function (d) { return d > 0.95; }) && streets.some(function (d) { return d < 0.05; }));
  assert.ok(s.u.uGlow.value.x > 0.5, 'the logo is on watch');
});

test('Iso City: a second drop raises the stakes', function () {
  const tall = [1, 2].map(function (drops) { const s = city(); play(s, 'peak', 0, 8, { more: { drops } }); return mean(heights(s)); });
  assert.ok(tall[1] > tall[0] * 1.03, tall.join(' then '));
});

test('Iso City, build: on the last beat before a drop that is known the city goes dark, and not before; unknown, never', function () {
  for (const known of [true, false]) {
    const s = city();
    let beat = play(s, 'breakdown', 0, 24), lit = 0, before = 1, last = 1;
    beat = play(s, 'build', beat, 16, { each: function (at) {
      if (at < 1) lit = 0;
      const now = mean(channel(s, 1));
      if (at > 14 && at < 14.98) before = Math.min(before, now);
      if (at > 15.4) last = Math.min(last, now);
      lit = Math.max(lit, now);
    }, change: known ? function (at) { return { story: tell('build', at, 16, { toDrop: 16 - at }) }; } : undefined });
    assert.ok(before > lit * 0.9, 'the lights are on up to it: ' + before + ' of ' + lit);
    assert.ok(known ? last < lit * 0.12 : last > lit * 0.9, 'toDrop ' + (known ? 'known' : 'not known') + ': ' + last + ' of ' + lit);
    assert.ok(s.u.uGlow.value.x > 0.5, 'the logo stays lit');
  }
});

test('Iso City: in four minutes of groove or peak the camera travels to many sights, and never leaps', function () {
  for (const ch of ['groove', 'peak'] as Chapter[]) {
    const s = city(), q = planCity().sights, near = new Set<number>();
    let last: THREE.Vector4 | null = null, worst = 0;
    for (let phrase = 0; phrase < 35; phrase++) play(s, ch, phrase * 16, 16, { dt: 1 / 30, variant: phrase, length: 560, each: function () {
      const t = s.u.uTile.value, w = function (d: number): number { return d - CITY * Math.floor(d / CITY + 0.5); };
      if (last) worst = Math.max(worst, Math.hypot(w(t.x - last.x), w(t.y - last.y)));
      last = t.clone();
      q.forEach(function (p, i) { if (Math.hypot(w(p[0] - t.x), w(p[1] - t.y)) < 3) near.add(i); });
    } });
    assert.ok(near.size >= 8, ch + ': it saw ' + near.size + ' of ' + q.length + ' sights');
    assert.ok(worst < 0.35, ch + ': it moved ' + worst.toFixed(2) + ' units in one frame of a thirtieth');
  }
});

test('Iso City: the square is a block of its own, clear of the rails, the canal and every landmark', function () {
  const p = planCity();
  assert.ok(p.squares.length > 30, 'there is always one near: ' + p.squares.length);
  for (const [x, z] of p.squares) {
    for (const [sx, sz] of p.sights.slice(5)) assert.ok(x !== sx || z !== sz, 'a landmark stands at ' + x + ', ' + z);
    assert.ok(Math.abs(x - 40) > 3 && Math.abs(x - 25) > 3 && Math.abs(z - 45) > 3);
  }
});

test('Iso City, a second breakdown: more lanterns go up than in the first', function () {
  const up = [0, 1].map(function (drops) { const s = city(); play(s, 'breakdown', 0, 32, { more: { drops } }); return s.u.uLanterns.value; });
  assert.ok(up[0] > 0.3 && up[1] > up[0] * 1.6, up.join(' then '));
});

test('Iso City: the camera never sees the city twice, on a wide screen too', function () {
  for (const [w, h] of [[1920, 1080], [2560, 1080], [3840, 1080]]) for (const ch of CHAPTERS) for (let variant = 0; variant < 4; variant++) {
    const s = city(); s.resize(w, h);
    play(s, ch, 0, 4, { variant });
    const cam = s.camera, R = new THREE.Vector3(), U = new THREE.Vector3(), F = new THREE.Vector3();
    cam.matrixWorld.extractBasis(R, U, F); // F points back at the camera
    const fl = Math.hypot(F.x, F.z), tallest = 1.02 * Math.max.apply(null, heights(s));
    for (const x of [cam.left, cam.right]) for (const [y, up] of [[cam.top, 0], [cam.bottom, tallest]]) {
      // the ground under a corner of the picture; at the bottom edge a tall tower stands nearer still
      const d = y / F.y - up * fl / F.y;
      for (const [r, f] of [[R.x, F.x], [R.z, F.z]]) assert.ok(Math.abs(r * x - f / fl * d) < CITY / 2 + 1, ch + ' ' + w + 'x' + h + ': ' + (r * x - f / fl * d));
    }
  }
});

// ---------------------------------------------------------------------------------------------------------------
// What only grows never steps back; what is in the air goes with the move; bars count from the drop; a DJ loops
// ---------------------------------------------------------------------------------------------------------------
type Inside = { climb: number; grown: number; dark: number };
function inside(s: IsoCity): Inside { return s as unknown as Inside; }

test('Iso City: nothing that only grows steps back at a beat line: the wave, the towers, the blocks, the dark streets', function () {
  let last = -Infinity;
  for (let b = 0; b <= 16; b += 0.002) { const w = dropWave(b); assert.ok(w >= last, 'the wave at beat ' + b.toFixed(3) + ': ' + w + ' after ' + last); last = w; }
  const s = city(), lit = function (): number { return B.filter(function (_, i) { return s.state[i * 4 + 1] > 0.07; }).length; };
  let beat = play(s, 'build', 0, 8), most = 0;
  beat = play(s, 'drop', beat, 14, { length: 16, each: function (at) { const n = lit(); if (at > 1) assert.ok(n >= most - 3, 'windows lit by the wave at beat ' + at.toFixed(2) + ': ' + n + ' after ' + most); most = at > 1 ? Math.max(most, n) : 0; } });
  for (const [ch, key] of [['build', 'climb'], ['intro', 'grown'], ['outro', 'dark']] as Array<[Chapter, keyof Inside]>) {
    const t = city(); let was = -Infinity;
    play(t, ch, 0.3, 32, { dt: 1 / 120, each: function (at) { const v = inside(t)[key]; assert.ok(v >= was, ch + ' at beat ' + at.toFixed(2) + ': ' + v + ' after ' + was); was = v; } });
    assert.ok(was > 0, ch + ' grew');
  }
});

test('Iso City: a DJ loops the last two beats of a chapter eight times, and nothing runs backwards', function () {
  for (const [ch, key] of [['build', 'climb'], ['intro', 'grown'], ['outro', 'dark']] as Array<[Chapter, keyof Inside]>) {
    const s = city();
    let beat = play(s, ch, 0, 32, { length: 32 }), was = inside(s)[key];
    for (let loop = 0; loop < 8; loop++) beat = play(s, ch, beat, 2, { change: function (at) { return { story: tell(ch, 30 + at, 32) }; }, each: function () {
      const v = inside(s)[key];
      assert.ok(v >= was, ch + ', loop ' + loop + ': ' + v + ' after ' + was);
      was = v;
    } });
  }
  // the loop lies over the line between the intro and the groove: the city that stands stays
  const s = city();
  let beat = play(s, 'groove', play(s, 'intro', 0, 32), 8, { length: 32 });
  const stood = heights(s).filter(function (h) { return h > 0.1; }).length;
  for (let loop = 0; loop < 4; loop++) {
    beat = play(s, 'intro', beat, 1, { change: function (at) { return { story: tell('intro', 31 + at, 32, { entered: at === 0 }) }; } });
    beat = play(s, 'groove', beat, 1, { length: 32 });
    assert.ok(heights(s).filter(function (h) { return h > 0.1; }).length > stood * 0.97, 'loop ' + loop + ': the city fell');
  }
});

/** The strength of all that is in the air: the shells and the light they throw on the city. */
function fire(s: IsoCity): number {
  const c = s.u.uShellCol.value;
  let sum = 0;
  s.u.uShell.value.forEach(function (sh, i) { if (c[i].w > 0 && sh.w > -1.001 && sh.w < 4) sum += Math.max(c[i].x, c[i].y, c[i].z) * Math.exp(-Math.max(sh.w, 0)); });
  s.u.uFire.value.forEach(function (l) { sum += l.w; });
  return sum;
}
test('Iso City: a move cuts nothing that is in the air: the fireworks go with the city, and come with it', function () {
  for (const [ch, side, moment, beats] of [['peak', 'exit', 'phrase', 6], ['peak', 'exit', 'break', 8], ['peak', 'arrive', 'phrase', 6], ['peak', 'arrive', 'return', 3], ['drop', 'exit', 'phrase', 6]] as Array<[Chapter, 'exit' | 'arrive', Moment, number]>) {
    const s = city(), ref = city(), per = 140 / 3600, lead = ch === 'drop' ? 8 : 24;
    play(s, ch, 0, lead, { length: 64 }); play(ref, ch, 0, lead, { length: 64 });
    assert.ok(fire(ref) > 0.5, 'there are fireworks');
    const n = Math.round(beats / per);
    let last = side === 'exit' ? 1 : 0, worst = 0;
    for (let i = 0; i <= n + 1; i++) {
      const v = Math.min(1, i / n), beat = lead + i * per, over = i > n;
      const f = function (c: Partial<Frame>): Frame { return Object.assign({ audio: clock(140, beat, 1 / 60, false), t: beat, beats: beat, travel: beat * 0.9, dt: 1 / 60, colors, variant: 0, story: tell(ch, beat, 64) }, AT_REST, c); };
      s.update(f(over && side === 'arrive' ? {} : side === 'exit' ? { exit: v, moment, own: true, moveBeats: beats } : { arrive: v, moment, own: true, moveBeats: beats }));
      ref.update(f({}));
      const share = fire(s) / fire(ref);
      worst = Math.max(worst, Math.abs(share - last)); last = share;
    }
    assert.ok(worst < 0.05, ch + ', ' + side + ' on a ' + moment + ': the fireworks changed by ' + worst.toFixed(2) + ' of their light in one frame');
  }
});

test('Iso City: a chapter that takes over between two beats switches no light in one frame (a drop may: it hits)', function () {
  const lights = function (s: IsoCity): Record<string, number> { const g = s.u.uGlow.value, u = s.u; return { face: g.w, rim: g.x, slit: g.y, scrim: u.uShipAt.value.z, pool: u.uShipAt.value.w, street: u.uStreetCol.value.x, heat: u.uMood.value.w, plan: u.uSquareB.value.w, windows: mean(channel(s, 1)) }; };
  for (const from of CHAPTERS) for (const to of CHAPTERS) for (const lead of [3.6, 16.37]) {
    if (to === from || to === 'drop') continue;
    const same = function (at: number): Partial<Frame> { return { audio: clock(140, at, 1 / 60, false) }; }; // the sound itself does not change
    const s = city(), beat = play(s, from, 0, lead, { length: 32, change: same }), was = lights(s);
    play(s, to, beat, 0.04, { length: 32, change: function (at) { return same(beat + at); } });
    const now = lights(s);
    for (const k of Object.keys(now)) assert.ok(Math.abs(now[k] - was[k]) < 0.17, from + ' to ' + to + ' after ' + lead + ' beats: ' + k + ' went from ' + was[k].toFixed(2) + ' to ' + now[k].toFixed(2) + ' in one frame');
  }
});

test('Iso City: a show seen again after a while has no shell in the middle of its burst', function () {
  const s = city();
  play(s, 'peak', 0, 20, { length: 64 });
  let first = true;
  play(s, 'peak', 63.4, 0.5, { length: 64, each: function () {
    if (!first) return;
    first = false;
    s.u.uShell.value.forEach(function (sh, i) { assert.ok(s.u.uShellCol.value[i].w === 0 || sh.w < -0.5, 'shell ' + i + ' appears ' + sh.w.toFixed(2) + ' beats into its burst'); });
  } });
});

test('Iso City: bars and phrases count from the drop\'s downbeat, wherever it fell on the running beat', function () {
  // a live drop on beat 101: the engine begins its bars and phrases anew there (audio.ts, phraseOrigin)
  const from = 101, s = city();
  const led = function (): string { return s.plan.buildings.map(function (b) { return b.lead > 0.6 ? 1 : 0; }).join(''); };
  const steps: number[] = [], turns: number[] = [], bursts: number[] = [];
  const go = function (ch: Chapter, at: number, beats: number): void {
    let climb = inside(s).climb, was = '', live = 99;
    play(s, ch, from + at, beats, { change: function (x) { const b = from + at + x, a = clock(140, b, 1 / 60, false); return { audio: Object.assign(a, { beatIndex: Math.floor(b) - from, beatInBar: ((Math.floor(b) - from) % 4 + 4) % 4 }) }; }, each: function (x) {
      const q = at + x;
      if (ch === 'build' && x > 0.1 && inside(s).climb !== climb && x / beats < 0.7) steps.push(q);
      climb = inside(s).climb;
      const age = s.u.uShell.value[0].w;
      if (ch === 'peak' && x > 9 && live < 0 && age >= 0) bursts.push(q);
      live = age;
      if (ch === 'peak' && x > 4) { const now = led(); if (was && now !== was && (!turns.length || q - turns[turns.length - 1] > 4)) turns.push(q); was = now; }
    } });
  };
  go('drop', 0, 16); go('peak', 16, 64); go('build', 80, 32);
  const off = function (list: number[], bar: number): number { return Math.max.apply(null, list.map(function (q) { return Math.abs(q / bar - Math.round(q / bar)) * bar; })); };
  assert.ok(steps.length >= 4 && off(steps, 4) < 0.1, 'the towers step on the bar lines: ' + steps.map(function (q) { return q.toFixed(2); }));
  assert.ok(bursts.length >= 4 && off(bursts, 8) < 0.1, 'the first shell bursts on a downbeat: ' + bursts.map(function (q) { return q.toFixed(2); }));
  assert.ok(turns.length >= 2 && turns.every(function (q) { return q % 16 < 1.5; }), 'the roofs that lead change with the phrase: ' + turns.map(function (q) { return q.toFixed(2); }));
});

test('Iso City: no part of the city is turned inside out: every turn in the shaders keeps its handedness, and turns the normal with it', function () {
  const src = materials(new IsoCity()).map(function (m) { return bare(m.vertexShader); }).join('\n');
  // the wheel's parts: x along the rim, y away from the hub, z across, as the shader has them
  const m = /w = vec3\((c \* \(iBox\.y \+ r\.y\)[^,]*), (q \* \(iBox\.y \+ r\.y\)[^,]*), 0\.0\); n = vec3\(([^,]*), ([^,]*), normal\.z\)/.exec(src);
  assert.ok(m, 'found the wheel\'s turn');
  const run = function (e: string, v: Record<string, number>): number { return Function.apply(null, Object.keys(v).concat('return ' + e.replace(/iBox\.y/g, 'R').replace(/r\.x/g, 'rx').replace(/r\.y/g, 'ry').replace(/normal\.x/g, 'nx').replace(/normal\.y/g, 'ny') + ';')).apply(null, Object.keys(v).map(function (k) { return v[k]; })) as number; };
  for (let k = 0; k < 24; k++) {
    const c = Math.cos(k / 24 * 6.2831853), q = Math.sin(k / 24 * 6.2831853);
    const at = function (rx: number, ry: number): number[] { const v = { c, q, R: 1.45, rx, ry, nx: 0, ny: 0 }; return [run(m![1], v), run(m![2], v)]; };
    const o = at(0, 0), x = at(1, 0), y = at(0, 1), det = (x[0] - o[0]) * (y[1] - o[1]) - (x[1] - o[1]) * (y[0] - o[0]);
    assert.ok(det > 0.99, 'a part at ' + k + '/24 of the wheel is a mirror image: ' + det.toFixed(2));
    for (const [nx, ny, e] of [[1, 0, x], [0, 1, y]] as Array<[number, number, number[]]>) {
      const v = { c, q, R: 1.45, rx: 0, ry: 0, nx, ny }, n = [run(m![3], v), run(m![4], v)];
      assert.ok(n[0] * (e[0] - o[0]) + n[1] * (e[1] - o[1]) > 0.99, 'its normal points out of it');
    }
  }
  // the quarter turns: v.xz = vec2(+-v.z, +-v.x) keeps its handedness only with one minus sign; the normal takes the same
  let turns = 0;
  const re = /(\w+)\.xz = vec2\((-?)\1\.z, (-?)\1\.x\);/g;
  let t: RegExpExecArray | null;
  while ((t = re.exec(src))) { turns++; assert.ok((t[2] === '-') !== (t[3] === '-'), 'a mirror: ' + t[0]); }
  assert.ok(turns >= 4, 'found the quarter turns: ' + turns);
});

test('Iso City: a slow frame moves the logo and the camera no further than its own time', function () {
  const go = function (dt: number, n: number): number[] { const s = city(); play(s, 'breakdown', 0, 4); for (let i = 1; i <= n; i++) { const beat = 4 + i * dt * 140 / 60; s.update(Object.assign({ audio: clock(140, beat, dt, false), t: beat, beats: beat, travel: 0, dt, colors, variant: 2, story: tell('groove', i * dt, 64, { entered: i === 1 }) }, AT_REST)); } const q = s as unknown as { shipX: number; az: number }; return [q.shipX, q.az]; };
  const from = go(0, 0);
  for (const dt of [0.055, 0.12]) {
    const one = go(dt, 1), many = go(dt / 16, 16);
    for (let k = 0; k < 2; k++) {
      const way = Math.abs(many[k] - from[k]);
      assert.ok(way > 1e-3 && Math.abs(one[k] - many[k]) < 0.5 * way, 'a frame of ' + dt + ' s went from ' + from[k] + ' to ' + one[k] + ', its time goes to ' + many[k]);
    }
  }
});

test('Iso City: the dancers stand on their roof, and not in what is built on it', function () {
  const s = new IsoCity();
  let n = 0, off = 0, all = 0, asked = 0, inside = 0;
  for (const q of s.floors) {
    const r = q.r, built = onRoof(s.plan, r);
    let many = 0;
    s.dancers.forEach(function (men, k) {
      for (let i = q.from[k]; i < q.to[k]; i += 10, many++) {
        if (built.some(function (p) { return Math.abs(men[i + 4] - p[0]) < p[2] && Math.abs(men[i + 5] - p[1]) < p[3]; })) inside++;
        if (!r.round) { assert.ok(Math.abs(men[i + 4] - r.x) < r.hx && Math.abs(men[i + 5] - r.z) < r.hz, 'on the roof'); continue; }
        const d = Math.hypot(men[i + 4] - r.x, men[i + 5] - r.z);
        n++; if (d > r.hx || d < r.hx * 0.417) off++;
      }
    });
    asked += r.many || Math.min(26, Math.floor(r.hx * r.hz * 36));
    all += many;
  }
  assert.equal(all, s.dancers.reduce(function (sum, men) { return sum + men.length / 10; }, 0));
  assert.ok(all > 0.9 * asked, 'nearly everybody found room: ' + all + ' of ' + asked);
  assert.equal(inside, 0, inside + ' stand in a wall or a machine');
  assert.ok(n > 100, 'round roofs have dancers: ' + n);
  assert.equal(off, 0, off + ' of ' + n + ' stand in the air or in a wall');
});

// ---------------------------------------------------------------------------------------------------------------
// The toys, the figures and the plane
// ---------------------------------------------------------------------------------------------------------------
test('Iso City: no crane stands in a pool, a garden or on a landing place', function () {
  const p = planCity().boxes, cranes = new Set<string>(), key = function (o: number): string { return p.lot[o + 2] + ',' + p.lot[o + 3]; };
  for (let o = 0; o < p.lot.length; o += 4) if (p.sty[o] === 9) cranes.add(key(o));
  assert.ok(cranes.size > 8, 'found the cranes: ' + cranes.size);
  for (let o = 0; o < p.lot.length; o += 4) if (cranes.has(key(o)) && p.sty[o] < 4.5 && p.sty[o + 3] === 1 && p.y[o + 2] === 1) assert.ok(p.sty[o + 1] * 23 % 1 >= 0.62, 'the roof under a crane is bare');
});

test('Iso City: every toy is as large as the scene takes it to be', function () {
  const raw = zlib.gunzipSync(fs.readFileSync('live/iso-city/toys.bin.gz')), file = new Packed(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
  for (const name of Object.keys(TOYS) as Array<keyof typeof TOYS>) {
    const p = file.places(name + '.p'), lo = [9, 9, 9], hi = [-9, -9, -9];
    for (let i = 0; i < p.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p[i]); hi[i % 3] = Math.max(hi[i % 3], p[i]); }
    const is = [(hi[2] - lo[2]) / 2, (hi[0] - lo[0]) / 2, hi[1]];
    is.forEach(function (x, i) { assert.ok(Math.abs(x - TOYS[name][i + 1]) < 0.012, name + ': ' + ['half its length', 'half its width', 'its height'][i] + ' is ' + x.toFixed(3) + ', not ' + TOYS[name][i + 1]); });
  }
});

test('Iso City: no car drives through the one before it: a lane has one speed and room between its cars', function () {
  const lanes: { [k: string]: Array<{ at: number; speed: number; half: number }> } = {};
  let n = 0;
  new IsoCity().scene.traverse(function (o) {
    const m = o as THREE.Mesh, g = m.geometry as THREE.BufferGeometry | undefined, size = m.material && (m.material as THREE.ShaderMaterial).uniforms.uToy;
    if (!g || !g.attributes.iCar || !size) return; // (the streaks have none)
    const a = g.attributes.iCar.array as ArrayLike<number>, half = size.value.x * size.value.y;
    for (let i = 0; i < a.length; i += 4, n++) {
      const way = [a[i], a[i + 3] * 3 % 1 < 0.5, a[i + 3] * 7 % 1 < 0.5].join();
      (lanes[way] = lanes[way] || []).push({ at: a[i + 1] % CITY, speed: a[i + 2], half });
    }
  });
  assert.ok(n > 350, 'found the cars: ' + n);
  for (const k of Object.keys(lanes)) {
    const l = lanes[k].sort(function (p, q) { return p.at - q.at; });
    l.forEach(function (c, i) {
      const next = l[(i + 1) % l.length], gap = (next.at - c.at + CITY) % CITY - c.half - next.half;
      assert.equal(c.speed, next.speed, 'one speed in lane ' + k);
      assert.ok(l.length < 2 || gap > 0.5, 'room between two cars in lane ' + k + ': ' + gap.toFixed(2));
    });
  }
});

test('Iso City: every dancer in the picture is drawn, and nobody when there is no party', function () {
  const s = city();
  let beat = play(s, 'peak', 0, 6, { length: 64 });
  for (let look = 0; look < 6; look++) {
    beat = play(s, 'peak', beat, 5, { length: 64, variant: look });
    const drawn = new Set<string>(), t = s.u.uTile.value, R = s.u.uRight.value, U = s.u.uUp.value;
    s.onRoofs.forEach(function (o) { const a = o.buf.array as Float32Array; for (let i = 0; i < o.g.instanceCount; i++) drawn.add([a[i * 10], a[i * 10 + 4], a[i * 10 + 5], a[i * 10 + 8]].join()); });
    let seen = 0, missing = 0;
    for (const q of s.floors) {
      const b = s.plan.buildings[q.r.b], y = s.state[q.r.b * 4] * q.r.f + q.r.a, w = function (d: number): number { return d - CITY * Math.floor(d / CITY + 0.5); };
      s.dancers.forEach(function (men, k) {
        for (let i = q.from[k]; i < q.to[k]; i += 10) {
          const x = w(b.x - t.x) + men[i + 4], z = w(b.z - t.y) + men[i + 5], sx = x * R.x + z * R.z, sy = x * U.x + z * U.z + y * U.y;
          if (Math.abs(sx) > s.camera.right || sy > s.camera.top || sy + 0.35 * U.y < s.camera.bottom) continue;
          seen++; if (!drawn.has([men[i], men[i + 4], men[i + 5], men[i + 8]].join())) missing++;
        }
      });
    }
    assert.ok(seen > 150, 'there is a party: ' + seen);
    assert.equal(missing, 0, missing + ' of ' + seen + ' dancers are left out');
    assert.ok(drawn.size < 0.6 * s.dancers.reduce(function (n, men) { return n + men.length / 10; }, 0), 'and most of those out of the picture are');
  }
  const day = city();
  play(day, 'groove', 0, 4, { length: 64 });
  assert.equal(day.onRoofs.reduce(function (n, o) { return n + o.g.instanceCount; }, 0), 0, 'by day nobody dances');
});

/** The plane: points on its box, where they are in the picture (heights from the middle) and in the letters' own plane (-1..1, -0.25..0.25). */
function planeAt(s: IsoCity): { mid: number[]; screen: number[][]; letters: number[][] } {
  const m = s.u.uPlane.value, R = s.u.uRight.value, U = s.u.uUp.value, t = s.u.uTile.value, q = s.u.uShipMat.value, at = s.u.uShipAt.value, zoom = s.camera.top * 2, P = TOYS.plane;
  const see = function (x: number, y: number, z: number): number[] { const p = new THREE.Vector3(x, y, z).applyMatrix4(m); p.x -= t.x; p.z -= t.y; return [p.dot(R) / zoom, p.dot(U) / zoom]; };
  const screen: number[][] = [];
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) for (const y of [0.1, P[3]]) screen.push(see((i / 2 - 1) * P[2], y, (j / 2 - 1) * P[1]));
  return { mid: see(0, 0, 0), screen, letters: screen.map(function (p) { const x = p[0] - at.x, y = p[1] - at.y; return [q.x * x + q.y * y, q.z * x + q.w * y]; }) };
}
test('Iso City: the plane flies its round in the picture, never before the letters, and is gone when they fill it', function () {
  const share: { [c: string]: number } = {};
  for (const ch of CHAPTERS) {
    const s = city(), aspect = 16 / 9;
    let n = 0, seen = 0;
    play(s, ch, 0, 72, { length: 72, each: function (b) {
      const p = planeAt(s), inside = p.screen.some(function (q) { return Math.abs(q[0]) < aspect / 2 && Math.abs(q[1]) < 0.5; });
      n++; if (inside) seen++;
      assert.ok(!inside || !p.letters.some(function (q) { return Math.abs(q[0]) < 1.01 && Math.abs(q[1]) < 0.26; }), ch + ', beat ' + b.toFixed(1) + ': the plane is before the letters');
      if (ch === 'drop') assert.ok(!inside, 'a plane in the drop, at beat ' + b.toFixed(1));
    } });
    share[ch] = seen / n;
  }
  assert.ok(share.groove > 0.7 && share.peak > 0.7 && share.breakdown > 0.7, 'it is there by day and at the party: ' + JSON.stringify(share));
  assert.ok(share.build > 0.3 && share.build < 0.8, 'and leaves before the drop: ' + share.build);
});

test('Iso City: the plane keeps to the music\'s clock, never leaps, and flies the way its nose points, leaning into the turn', function () {
  const s = city();
  let last: THREE.Vector3 | null = null, way: THREE.Vector3 | null = null, beat = 0;
  for (const ch of ['groove', 'breakdown', 'build', 'peak', 'outro'] as Chapter[]) beat = play(s, ch, beat, 33, { length: 33, each: function (b) {
    const m = s.u.uPlane.value, X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), t = s.u.uTile.value;
    m.extractBasis(X, Y, Z);
    const k = TOYS.plane[0];
    for (const v of [X, Y, Z]) assert.ok(Math.abs(v.length() - k) < 1e-3 * k, 'it keeps its size');
    assert.ok(Math.abs(X.dot(Y)) + Math.abs(Y.dot(Z)) + Math.abs(Z.dot(X)) < 1e-3 && m.determinant() > 0, 'square, and no mirror image');
    const at = new THREE.Vector3(m.elements[12] - t.x, 0, m.elements[14] - t.y);
    if (last && b > 0.1) {
      const step = at.clone().sub(last);
      assert.ok(step.length() < 0.5, ch + ', beat ' + b.toFixed(2) + ': it leapt ' + step.length().toFixed(2));
      if (ch === 'groove' && b > 8) {
        assert.ok(step.clone().normalize().dot(Z.clone().setY(0).normalize()) > 0.9, 'it flies sideways at beat ' + b.toFixed(1));
        assert.ok(Y.y > 0.8 * k && (!way || Y.dot(step.clone().sub(way)) > 0), 'it leans to the outside of its turn at beat ' + b.toFixed(1));
      }
      way = step;
    }
    last = at;
  } });
});

test('Iso City: a DJ holds a loop of two beats, or cues away, and the plane flies on: no leap, never back, and on the beat again after it', function () {
  const s = city(), per = 140 / 3600;
  let last: THREE.Vector3 | null = null, n = 0;
  const go = function (beat: number, what: string): void {
    s.update(Object.assign({ audio: clock(140, beat, 1 / 60, false), t: n / 60, beats: n * per, travel: n * per, dt: 1 / 60, colors, variant: 0, story: tell('groove', 20, 64) }, AT_REST));
    const m = s.u.uPlane.value, t = s.u.uTile.value, at = new THREE.Vector3(m.elements[12] - t.x, 0, m.elements[14] - t.y), nose = new THREE.Vector3(m.elements[8], 0, m.elements[10]).normalize();
    if (last) { const step = at.clone().sub(last); assert.ok(step.length() < 0.8, what + ': it leapt ' + step.length().toFixed(2)); assert.ok(n < 60 || step.dot(nose) > 0, what + ': it flew back'); }
    last = at; n++;
  };
  let beat = 0;
  for (let i = 0; i < 400; i++, beat += per) go(beat, 'before');
  for (let i = 0; i < 700; i++) go(beat + (i * per) % 2, 'in the loop');
  beat += 45;                                          // a cue
  for (let i = 0; i < 1500; i++, beat += per) go(beat, 'after the cue');
  const a = s.u.uPlane.value.elements, b = city();
  b.update(Object.assign({ audio: clock(140, beat - per, 1 / 60, false), t: (n - 1) / 60, beats: 0, travel: 0, dt: 1 / 60, colors, variant: 0, story: tell('groove', 20, 64) }, AT_REST));
  const c = b.u.uPlane.value.elements, turn = function (e: number[], o: IsoCity): number { const R = o.u.uRight.value, U = o.u.uUp.value; return Math.atan2(e[8] * R.x + e[10] * R.z, e[8] * U.x + e[10] * U.z); };
  assert.ok(Math.abs(Math.sin((turn(a, s) - turn(c, b)) / 2)) < 0.02, 'on the beat again');
});

test('Iso City, intro: no train runs before its track stands', function () {
  const s = city();
  const beat = play(s, 'intro', 0, 32, { each: function (at) { assert.equal(s.u.uRun.value.z, 0, 'a train at beat ' + at.toFixed(1)); } });
  play(s, 'groove', beat, 16, { length: 64 });
  assert.ok(s.u.uRun.value.z > 0.95, 'and then they run');
});

// ---------------------------------------------------------------------------------------------------------------
// The music's clock
// ---------------------------------------------------------------------------------------------------------------
test('Iso City: what moves on the beat follows the music\'s clock, not the scene\'s own count', function () {
  for (const ch of CHAPTERS) {
    const a = city(), b = city();
    for (let i = 0; i < 40; i++) {
      const pos = 100 + i * 0.13;
      const f = function (off: number): Frame { return Object.assign({ audio: clock(126, pos, 1 / 60, false), t: i / 60, beats: i * 0.13 + off, travel: i * 0.1, dt: 1 / 60, colors, variant: 2, story: tell(ch, i * 0.13, 32) }, AT_REST); };
      a.update(f(0)); b.update(f(0.4));
      assert.deepEqual(read(b), read(a), ch + ' moved with the scene\'s own beat count');
    }
  }
});

test('Iso City: nothing it lights pulses faster than the beat', function () {
  for (const ch of CHAPTERS) {
    const s = city();
    const tracks: Record<string, number[]> = { glow: [], light: [], street: [], neon: [] };
    play(s, ch, 0, 16, { each: function () {
      tracks.glow.push(s.u.uGlow.value.x); tracks.light.push(s.u.uShipAt.value.w); tracks.street.push(s.u.uStreetCol.value.x); tracks.neon.push(mean(channel(s, 2)));
    } });
    for (const k of Object.keys(tracks)) {
      const v = tracks[k];
      let peaks = 0;
      for (let i = 1; i < v.length - 1; i++) if (v[i] > v[i - 1] + 0.02 && v[i] >= v[i + 1]) peaks++;
      assert.ok(peaks <= 17, ch + ': ' + k + ' peaked ' + peaks + ' times in 16 beats');
    }
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Its own exit and entrance: the city sinks into the ground toward the logo, and rises out of it. While none plays it is
// exactly the usual show; a move is a pure function of exit / arrive (called off, it leaves no trace); it ends at home.
// ---------------------------------------------------------------------------------------------------------------
test('Iso City declares its own moves at every moment the contract gives it', function () {
  assert.deepEqual(new IsoCity().story, { drop: 'own' }, 'it tells its own story, and draws its own drop');
  const m = new IsoCity().moves;
  assert.deepEqual(m.exit, { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } });
  assert.deepEqual(m.arrive, { drop: { own: 1, under: 'cut' }, break: { own: 12, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } });
});

const RESTS: Array<[string, Partial<Frame>]> = [
  ['the set\'s hand-over playing over it as it leaves (not own)', { exit: 0.5, moment: 'phrase', own: false, moveBeats: 4 }],
  ['the set\'s hand-over playing over it as it comes in (not own)', { arrive: 0.3, moment: 'drop', own: false, moveBeats: 1 }],
];
for (const [name, change] of RESTS) test('Iso City at rest, ' + name + ': exactly its usual picture', function () {
  const a = city(), b = city();
  play(a, 'peak', 20, 2); play(b, 'peak', 20, 2, { change: function () { return change; } });
  assert.deepEqual(read(b), read(a));
  assert.deepEqual(a.u.uFrontC.value.toArray(), [0, 0, 0, 0]);
});

for (const ch of CHAPTERS) test('Iso City: a move called off in ' + ch + ' leaves no trace', function () {
  const moves: Array<(v: number) => Partial<Frame>> = [
    function (v) { return { exit: v, moment: 'phrase', own: true, moveBeats: 6 }; },
    function (v) { return v > 0 ? { arrive: v, moment: 'break', own: true, moveBeats: 12 } : {}; },
  ];
  for (const move of moves) {
    const still = city(), moved = city();
    let beat = play(still, ch, 8, 2, { length: 32 }); play(moved, ch, 8, 2, { length: 32 });
    const go = function (s: IsoCity, c?: (at: number) => Partial<Frame>): void { play(s, ch, beat, 4, { length: 32, change: c }); };
    go(still); go(moved, function (at) { return move(at < 2 ? 0.3 * at : 0.3 * (4 - at)); });
    assert.notDeepEqual(read(moved).state, read(still).state, 'the move showed');
    beat += 4;
    go(still); go(moved);
    assert.deepEqual(read(moved), read(still));
  }
});

const WHOLE: Array<{ moment: Moment; side: 'exit' | 'arrive'; beats: number; perFrame: number }> = [
  { moment: 'break', side: 'exit', beats: 8, perFrame: 0.12 }, { moment: 'phrase', side: 'exit', beats: 6, perFrame: 0.15 },
  { moment: 'return', side: 'exit', beats: 3, perFrame: 0.25 }, { moment: 'drop', side: 'arrive', beats: 1, perFrame: 0.5 },
  { moment: 'break', side: 'arrive', beats: 12, perFrame: 0.1 }, { moment: 'phrase', side: 'arrive', beats: 6, perFrame: 0.15 },
];
for (const bpm of [120, 174]) for (const m of WHOLE) test('Iso City, a whole ' + m.side + ' on a ' + m.moment + ' at ' + bpm + ' BPM, from every chapter', function () {
  for (const ch of CHAPTERS) {
    const s = city(), ref = city();
    const lead = play(s, ch, 8, 2, { bpm, length: 32 }); play(ref, ch, 8, 2, { bpm, length: 32 });
    // how much of each building in the picture stands (-1: it is not in the picture)
    const share = function (): number[] { const a = heights(s), b = heights(ref), seen = inPicture(ref); return a.map(function (h, i) { return b[i] > 0.05 && seen[i] ? h / b[i] : -1; }); };
    let last: number[] | null = null, worst = 0;
    const n = Math.round(m.beats / (bpm / 3600));
    for (let i = 0; i <= n; i++) {
      const v = i / n, beat = lead + i * bpm / 3600;
      const f = function (c: Partial<Frame>): Frame { return Object.assign({ audio: clock(bpm, beat, 1 / 60, false), t: beat, beats: beat, travel: beat * 0.9, dt: 1 / 60, colors, variant: 0, story: tell(ch, 2 + i * bpm / 3600, 32) }, AT_REST, c); };
      s.update(f(m.side === 'exit' ? { exit: v, moment: m.moment, own: true, moveBeats: m.beats } : { arrive: v, moment: m.moment, own: true, moveBeats: m.beats }));
      ref.update(f({}));
      const now = share();
      if (last) for (let k = 0; k < now.length; k++) if (now[k] >= 0 && last[k] >= 0) worst = Math.max(worst, Math.abs(now[k] - last[k]));
      last = now;
      const gone = m.side === 'exit' ? v === 1 : v === 0, home = m.side === 'exit' ? v === 0 : v === 1;
      if (gone) assert.ok(now.every(function (x) { return x <= 0; }), ch + ': all of it has sunk');
      if (home) assert.deepEqual(heights(s), heights(ref), ch + ': all of it stands');
    }
    finite(s, ch);
    assert.ok(worst <= m.perFrame, ch + ': a building moved ' + worst.toFixed(3) + ' of its height in one frame');
  }
});
