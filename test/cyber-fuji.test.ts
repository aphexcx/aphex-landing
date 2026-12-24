// The Cyber Fuji scene: update() never throws and keeps every uniform finite; no level leaves a thing away
// from home; no wrapped value shows its cut; the drawn floor never runs backwards; and beat moves follow the
// live beat clock, not the scene's own count.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CyberFuji } from '../src/visualizer/scenes/cyber-fuji';
import { AT_REST, Frame, Moment, Scene, U } from '../src/visualizer/scene';
import { plan } from '../src/visualizer/transitions';

function colors() {
  return { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.2, 0.6, 1), c: new THREE.Color(0.05, 0.1, 0.4) };
}
function audio(over: Record<string, unknown> = {}): Frame['audio'] {
  return Object.assign({
    time: 10, dt: 1 / 60, bpm: 126, beatPos: 20, beatPhase: 0, beatIndex: 20, beatInBar: 0, barPhase: 0,
    beat: 1, kick: 1, bass: 0.6, mid: 0.5, high: 0.5, level: 0.5, intensity: 0.9, dropFlash: 0,
    micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false,
    onBeat: true, onKick: true, onBar: true, onPhrase: false, onDrop: false, onBreakdown: false,
  }, over) as Frame['audio'];
}
function frame(over: Partial<Frame> = {}): Frame {
  return Object.assign({ audio: audio(), t: 10, beats: 20, travel: 20, dt: 1 / 60, colors: colors(), variant: 0 }, over);
}
function u(s: CyberFuji, name: string): unknown {
  return s.material.uniforms[name] ? s.material.uniforms[name].value : undefined;
}
function num(s: CyberFuji, name: string): number { return u(s, name) as number; }
function vec(s: CyberFuji, name: string): number[] { return (u(s, name) as THREE.Vector2 | THREE.Vector4).toArray(); }

const ROWS: Array<[string, Partial<Frame>]> = [
  ['a normal frame', {}],
  ['no audio at all', { audio: undefined as unknown as Frame['audio'] }],
  ['dt 0', { dt: 0 }],
  ['bpm 0 and silence', { audio: audio({ bpm: 0, intensity: 0, kick: 0, beat: 0, onKick: false }) }],
  ['a negative variant', { variant: -7 }],
  ['a huge variant', { variant: 1e9 + 3 }],
  ['hours into a locked set', { t: 4e4, beats: 9e4, travel: 4095.99, audio: audio({ beatPos: 9e4 + 0.5, beatPhase: 0.5 }) }],
];

function finiteUniforms(m: THREE.ShaderMaterial): string[] {
  const bad: string[] = [];
  for (const k of Object.keys(m.uniforms)) {
    const v = m.uniforms[k].value as unknown;
    const nums: number[] = typeof v === 'number' ? [v]
      : v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4 ? v.toArray()
      : v instanceof THREE.Color ? [v.r, v.g, v.b]
      : [];
    if (nums.some((n) => !Number.isFinite(n))) bad.push(k);
  }
  return bad;
}

for (const [name, over] of ROWS) {
  test('Cyber Fuji update() with ' + name + ': no throw, every uniform finite', function () {
    const s = new CyberFuji();
    s.enter();
    s.resize(1920, 1080);
    for (let i = 0; i < 3; i++) s.update(frame(over));
    assert.deepEqual(finiteUniforms(s.material), []);
  });
}

// Run the scene for a while at one steady state of the music, sampling the beat clock as the page would.
function settle(s: CyberFuji, over: Record<string, unknown>, seconds: number, end = 0): void {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i <= steps; i++) {
    const t = 10 + i / 60;
    const beatPos = end + i / 60 * 2.1; // 126 BPM from the beat given, never negative
    const ph = beatPos - Math.floor(beatPos);
    const bar = ((Math.floor(beatPos) % 4) + 4) % 4;
    s.update(frame({ t, audio: audio(Object.assign({ beatPos, beatPhase: ph, barPhase: (bar + ph) / 4, kick: Math.exp(-ph * 4.3), beat: Math.exp(-ph * 5), onPhrase: false }, over)) }));
  }
}

test('Cyber Fuji: no level leaves the sun away from home (up unless the page says breakdown)', function () {
  for (const intensity of [0.3, 0.5, 0.65, 0.75, 0.9, 1.1]) {
    const s = new CyberFuji();
    s.enter();
    settle(s, { intensity, breakdown: false }, 8);
    assert.ok(Math.abs(num(s, 'uBat') - 1) < 1e-3, 'intensity ' + intensity + ': battery ' + num(s, 'uBat'));
    settle(s, { intensity: 0.18, breakdown: true }, 20);
    assert.ok(num(s, 'uBat') < 0.01, 'a breakdown sets the sun: battery ' + num(s, 'uBat'));
  }
});

test('Cyber Fuji: the clouds\' bob is out and back on the bar, at any level', function () {
  for (const intensity of [0.3, 0.65, 1]) {
    const s = new CyberFuji();
    s.enter();
    for (const bar of [0, 0.5, 0.9999]) {
      s.update(frame({ audio: audio({ intensity, barPhase: bar }) }));
      assert.ok(Math.abs(num(s, 'uCloudBob')) < 1e-3, 'intensity ' + intensity + ' at bar phase ' + bar + ': ' + num(s, 'uCloudBob'));
    }
  }
});

test('Cyber Fuji: the floor\'s light wave has no cut where the beat wraps', function () {
  for (const intensity of [0.3, 0.65, 1]) {
    const s = new CyberFuji();
    s.enter();
    s.update(frame({ audio: audio({ intensity, beatPhase: 0.9999 }) }));
    const before = vec(s, 'uWave')[1];
    s.update(frame({ audio: audio({ intensity, beatPhase: 0 }) }));
    const after = vec(s, 'uWave')[1];
    assert.ok(before < 0.01 && after < 0.01, 'intensity ' + intensity + ': ' + before + ' then ' + after);
  }
});

test('Cyber Fuji: integrated phases wrap at exactly the period of what they drive', function () {
  const s = new CyberFuji();
  s.enter();
  settle(s, { intensity: 1, breakdown: false }, 400);
  assert.ok(num(s, 'uStripe') >= 0 && num(s, 'uStripe') < Math.PI * 2 / 100, 'sun stripes (sin of 100 x) ' + num(s, 'uStripe'));
  assert.ok(num(s, 'uCloudX') >= 0 && num(s, 'uCloudX') < 4, 'clouds (mod 4) ' + num(s, 'uCloudX'));
});

test('Cyber Fuji: the kick\'s jolt never moves the floor in depth (the drawn floor never runs backwards)', function () {
  const s = new CyberFuji();
  s.enter();
  const ys: number[] = [];
  for (let i = 0; i < 30; i++) {
    const ph = i / 30;
    s.update(frame({ audio: audio({ intensity: 1, beatPhase: ph, kick: Math.exp(-ph * 4.3) }) }));
    ys.push(vec(s, 'uJolt')[1]);
  }
  assert.ok(Math.max(...ys) - Math.min(...ys) < 1e-9, 'depth jolt moved: ' + Math.min(...ys) + '..' + Math.max(...ys));
});

test('Cyber Fuji: beat moves follow the live beat, wherever between two beats the scene began', function () {
  const at = (sceneBeats: number): number[] => {
    const s = new CyberFuji();
    s.enter();
    s.uSeed.value = 3;
    s.update(frame({ beats: sceneBeats, audio: audio({ beatPos: 120.25, beatPhase: 0.25, barPhase: 0.0625, intensity: 1 }) }));
    return vec(s, 'uWave').concat(vec(s, 'uJolt'), vec(s, 'uBt'), [num(s, 'uCloudBob')]);
  };
  assert.deepEqual(at(7.0), at(7.6));
});

// ---- Its own exit and entrance (transitions-interface.md): the day ----
// Nightfall as it leaves at a breakdown; sunrise as it comes in (on a drop inside the beat, at a return or a
// phrase as a dawn).

/** A scene with enter()'s random pick pinned, so two of them draw the same frames alike. */
function pinned(): CyberFuji {
  const s = new CyberFuji();
  s.enter();
  s.uSeed.value = 5;
  s.resize(1920, 1080);
  return s;
}
/** The scene's own uniforms (not the shared ones), as numbers. */
function ownUniforms(s: CyberFuji): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const k of Object.keys(s.material.uniforms)) {
    if (k in U) continue;
    const v = s.material.uniforms[k].value as unknown;
    out[k] = typeof v === 'number' ? [v] : (v as THREE.Vector4).toArray();
  }
  return out;
}
/** The music's clock at `beat` (bpm), as the page's audio frame has it, the kick in. */
function clock(bpm: number, beat: number, dt: number, breakdown = false): Frame['audio'] {
  const bi = Math.floor(beat);
  const ph = beat - bi;
  return audio({ time: beat * 60 / bpm, dt: dt, bpm: bpm, beatPos: beat, beatPhase: ph, beatIndex: bi,
    beatInBar: bi % 4, barPhase: ((bi % 4) + ph) / 4, beat: Math.exp(-ph * 5), kick: breakdown ? 0 : Math.exp(-ph * 4.3),
    intensity: breakdown ? 0.2 : 0.9, breakdown: breakdown, onBeat: false, onKick: false, onBar: false });
}
/** A frame of a show `beat` beats into the music at `bpm`, with the change fields given. */
function at(bpm: number, beat: number, dt: number, change: Partial<Frame>, breakdown = false): Frame {
  return Object.assign({ audio: clock(bpm, beat, dt, breakdown), t: beat * 60 / bpm, beats: beat, travel: beat, dt: dt,
    colors: colors(), variant: 0 }, AT_REST, change);
}
/** The shader's floor light at a distance d below the horizon (its CPU twin): 1 lit, 0.08 out. */
function floorLight(u: Record<string, number[]>, d: number): number {
  const [, , front, edge] = u.uDusk;
  const t = Math.min(1, Math.max(0, (d - (front - edge)) / (2 * edge)));
  return 1 - 0.92 * t * t * (3 - 2 * t);
}
/** The shader's shadow on Fuji at a height y of the mountain (its CPU twin): 0 lit, 1 in the night's shadow. */
function fujiShadow(u: Record<string, number[]>, y: number): number {
  const edge = u.uDusk[3];
  const [line, , , amount] = u.uDuskB;
  const t = Math.min(1, Math.max(0, (y - (line - edge)) / (2 * edge)));
  return amount * (1 - t * t * (3 - 2 * t));
}

const ALL_OWN: Array<{ name: string; moment: Moment; side: 'exit' | 'arrive'; beats: number; breakdown: boolean }> = [
  { name: 'nightfall (its exit at a breakdown)', moment: 'break', side: 'exit', beats: 8, breakdown: true },
  { name: 'sunrise on a drop', moment: 'drop', side: 'arrive', beats: 1, breakdown: false },
  { name: 'dawn at a return', moment: 'return', side: 'arrive', beats: 3, breakdown: false },
  { name: 'dawn at a phrase', moment: 'phrase', side: 'arrive', beats: 6, breakdown: false },
];

test('Cyber Fuji declares its own day where it has one, and a hand-over of the set that suits it elsewhere', function () {
  assert.deepEqual(new CyberFuji().moves, {
    exit: { break: { own: 8, under: 'fade' }, return: 'zoom-through', phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, break: 'drift', return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
  });
});

test('Cyber Fuji: the engine takes its moves as declared', function () {
  const fuji = new CyberFuji();
  const plain = { name: 'Plain', kind: 'both', moves: undefined } as unknown as Scene;
  const half = (): number => 0.5;
  const pick = (m: Moment, from: Scene, to: Scene): string => {
    const p = plan(m, from, to, half, null);
    return [p.style, p.out, p.mix, p.into, p.outOwn ? 1 : 0, p.inOwn ? 1 : 0].join(' ');
  };
  assert.equal(pick('break', fuji, plain), 'fade 8 1 0 1 0');          // nightfall, then a fade
  assert.equal(pick('drop', plain, fuji), 'cut 0 0 1 0 1');            // the cut, then the sunrise in the beat
  assert.equal(pick('return', plain, fuji), 'fade 0 1 3 0 1');         // a fade into the night, then the dawn
  assert.equal(pick('phrase', plain, fuji), 'fade 0 2 6 0 1');         // between two tracks the same over 8 beats, bar to bar
  assert.equal(pick('return', fuji, plain), 'zoom-through 0 4 0 0 0'); // on into the sun
  assert.equal(pick('phrase', fuji, plain), 'fade 8 4 0 1 0');         // between two tracks its fullest exit: nightfall
  assert.equal(pick('break', plain, fuji), 'drift 0 16 0 0 0');        // it comes up behind a rest
});

// Every way a frame says 'no own move of mine now': the uniforms are exactly those of the show simply playing.
const RESTS: Array<[string, Partial<Frame>]> = [
  ['a frame without the change fields (as before the engine)', { exit: undefined, arrive: undefined, moment: undefined, own: undefined, moveBeats: undefined } as unknown as Partial<Frame>],
  ['the set\'s hand-over playing over it as it leaves (not own)', { exit: 0.5, moment: 'phrase', own: false, moveBeats: 4 }],
  ['the set\'s hand-over playing over it as it comes in (not own)', { arrive: 0.3, moment: 'break', own: false, moveBeats: 16 }],
  ['its own exit at its first frame (exit 0)', { exit: 0, moment: 'break', own: true, moveBeats: 8 }],
  ['its own drop entrance at its last frame (arrive 1)', { arrive: 1, moment: 'drop', own: true, moveBeats: 1 }],
  ['its own dawn at its last frame (arrive 1)', { arrive: 1, moment: 'return', own: true, moveBeats: 3 }],
];
for (const [name, change] of RESTS) {
  test('Cyber Fuji at rest, ' + name + ': exactly its usual picture', function () {
    const a = pinned(), b = pinned();
    for (let i = 0; i < 4; i++) {
      a.update(at(128, 20 + i / 30, 1 / 60, {}));
      b.update(at(128, 20 + i / 30, 1 / 60, change));
      assert.deepEqual(ownUniforms(b), ownUniforms(a), 'frame ' + i);
    }
    // and the move's own uniforms are at home: the floor lit to the camera, Fuji lit to its foot, nothing else
    const u = ownUniforms(a);
    assert.deepEqual(u.uDusk, [0, 0, 1.3, 0.1]);
    assert.deepEqual(u.uDuskB, [-0.6, 0, 0, 0]);
    for (const d of [0, 0.3, 0.7, 1.2]) assert.equal(floorLight(u, d), 1, 'floor at ' + d);
    for (const y of [-0.45, 0, 0.5]) assert.equal(fujiShadow(u, y), 0, 'Fuji at ' + y);
  });
}

// A change that runs back (a breakdown called off, an entrance called off) leaves the show exactly where it would
// have been had it never moved: from the frame its value is home again, every uniform, frame for frame.
const RUN_BACK: Array<[string, (v: number) => Partial<Frame>, number, boolean]> = [
  ['its nightfall at a breakdown, exit 0 to 0.6 and back', function (v) { return { exit: v, moment: 'break', own: true, moveBeats: 8 }; }, 0.6, true],
  ['its dawn at a return, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'return', own: true, moveBeats: 3 }; }, 0.4, false],
  ['its dawn at a phrase, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'phrase', own: true, moveBeats: 6 }; }, 0.4, false],
  ['its sunrise on a drop, arrive 0 to 0.4 and back', function (v) { return { arrive: v, moment: 'drop', own: true, moveBeats: 1 }; }, 0.4, false],
];
for (const [name, change, peak, breakdown] of RUN_BACK) {
  for (const bpm of [120, 174]) {
    test('Cyber Fuji runs back cleanly at ' + bpm + ' BPM: ' + name, function () {
      const entrance = 'arrive' in change(0);
      const still = pinned(), moved = pinned();
      const N = 60;
      let differed = false;
      for (let i = 0; i <= 2 * N + 30; i++) {
        const beat = 20 + i * (bpm / 60) / 60;
        // to the peak over N frames, back over N, then 30 frames at rest
        const v = i <= N ? peak * i / N : i <= 2 * N ? peak * (2 * N - i) / N : 0;
        // an exit runs back to exit 0; an entrance runs back to arrive 0 (it is then not shown), and drawn
        // again later it is simply playing: from then on both are the show that never moved
        const c = entrance ? (i <= 2 * N ? change(v) : {}) : change(v);
        still.update(at(bpm, beat, 1 / 60, {}, breakdown));
        moved.update(at(bpm, beat, 1 / 60, c, breakdown));
        if (i > 0 && i < 2 * N && JSON.stringify(ownUniforms(moved)) !== JSON.stringify(ownUniforms(still))) differed = true;
        if (i > 2 * N || (!entrance && (i === 0 || i === 2 * N))) assert.deepEqual(ownUniforms(moved), ownUniforms(still), 'frame ' + i);
      }
      assert.ok(differed, 'the move showed at all');
    });
  }
}

// A whole own move at the tempos of a set, with frames of dt 0 and a stall: every uniform finite, the move's values
// in their bounds, its end exactly the show's usual picture; and no light comes on or goes out in one frame.
const BPMS = [120, 128, 140, 174];
for (const bpm of BPMS) {
  for (const m of ALL_OWN) {
    test('Cyber Fuji, a whole ' + m.name + ' at ' + bpm + ' BPM (dt 0 and a stall in it): finite, bounded, ends at home, no light in one frame', function () {
      const s = pinned(), ref = pinned();
      const spb = 60 / bpm;
      let beat = 16, step = 0, deepest = 0;
      let last: Record<string, number[]> | null = null;
      let worstFloor = 0, worstFuji = 0, worstNight = 0;
      const frames = Math.ceil(m.beats * spb * 60) + 3;
      for (let i = 0; i <= frames + 40; i++) {
        // 60 frames a second, a frame of dt 0 every seventh, and a 0.4 s stall a third of the way in
        const dt = i % 7 === 3 ? 0 : i === Math.floor(frames / 3) ? 0.4 : 1 / 60;
        beat += dt / spb;
        step += dt / spb;
        const v = Math.min(1, step / m.beats);
        const done = step >= m.beats;
        const change: Partial<Frame> = done ? {} : m.side === 'exit'
          ? { exit: v, moment: m.moment, own: true, moveBeats: m.beats }
          : { arrive: v, moment: m.moment, own: true, moveBeats: m.beats };
        s.update(at(bpm, beat, dt, change, m.breakdown));
        ref.update(at(bpm, beat, dt, {}, m.breakdown));
        const u = ownUniforms(s);
        const bad = Object.keys(u).filter(function (k) { return u[k].some(function (x) { return !Number.isFinite(x); }); });
        assert.deepEqual(bad, [], 'frame ' + i);
        const [sun, night, front, edge] = u.uDusk;
        const [line, glow, shutter, shade] = u.uDuskB;
        assert.ok(sun >= 0 && sun <= 1 && night >= 0 && night <= 1 && shutter >= 0 && shutter <= 1 && shade >= 0 && shade <= 1, 'uDusk ' + u.uDusk + ' uDuskB ' + u.uDuskB);
        assert.ok(front >= -0.3 - 1e-9 && front <= 1.5 + 1e-9 && edge >= 0.06 && edge <= 0.3, 'front ' + front + ' edge ' + edge);
        assert.ok(line >= -0.6 - 1e-9 && line <= 0.75 + 1e-9 && glow >= 0 && glow <= 1.5, 'line ' + line + ' glow ' + glow);
        deepest = Math.max(deepest, night);
        // no light comes on or goes out in one frame (a frame of dt 0 or the stall is not a frame of the move's pace;
        // after its exit the show is no longer drawn, so the step from exit 1 to the next frame is never seen)
        if (last && dt > 0 && dt < 0.1 && !(done && m.side === 'exit')) {
          for (let d = 0; d <= 1.2; d += 0.01) worstFloor = Math.max(worstFloor, Math.abs(floorLight(u, d) - floorLight(last, d)));
          for (let y = -0.45; y <= 0.55; y += 0.01) worstFuji = Math.max(worstFuji, Math.abs(fujiShadow(u, y) - fujiShadow(last, y)));
          worstNight = Math.max(worstNight, Math.abs(night - last.uDusk[1]));
        }
        last = u;
        if (done) assert.deepEqual(u, ownUniforms(ref), 'at home after the move, frame ' + i);
      }
      assert.ok(deepest > 0.5, 'the move showed at all: night ' + deepest);
      assert.ok(worstFloor <= 0.35, 'a stretch of the floor lit or went out in one frame: ' + worstFloor);
      assert.ok(worstFuji <= 0.35, 'a band of Fuji lit or went dark in one frame: ' + worstFuji);
      assert.ok(worstNight <= 0.15, 'the sky fell into night (or out of it) too fast: ' + worstNight);
    });
  }
}

// Its own move reads only the frame: wherever its clocks stand, and whatever the scene has been through, the
// same frame of the move gives the same move uniforms (no count of its own, no state kept between frames).
test('Cyber Fuji: its move is a pure function of the frame\'s change fields', function () {
  const a = pinned(), b = pinned();
  settle(b, { intensity: 0.2, breakdown: true }, 9);
  for (const m of ALL_OWN) {
    for (const v of [0.05, 0.3, 0.5, 0.8, 0.97]) {
      const change: Partial<Frame> = m.side === 'exit' ? { exit: v, moment: m.moment, own: true, moveBeats: m.beats }
        : { arrive: v, moment: m.moment, own: true, moveBeats: m.beats };
      a.update(at(126, 40.3, 1 / 60, change));
      b.update(at(140, 7.9, 0, change, true));
      assert.ok(ownUniforms(a).uDusk && ownUniforms(a).uDuskB, 'its move has its uniforms');
      assert.notDeepEqual([ownUniforms(a).uDusk, ownUniforms(a).uDuskB], [[0, 0, 1.3, 0.1], [-0.6, 0, 0, 0]], m.name + ' at ' + v + ': the move shows');
      assert.deepEqual([ownUniforms(a).uDusk, ownUniforms(a).uDuskB], [ownUniforms(b).uDusk, ownUniforms(b).uDuskB], m.name + ' at ' + v);
    }
  }
});

// Out-of-range change fields never reach the GPU as a NaN or outside the move's bounds.
test('Cyber Fuji: a broken change field gives a finite, bounded move', function () {
  const rows: Array<Partial<Frame>> = [
    { exit: NaN, moment: 'break', own: true, moveBeats: 8 },
    { arrive: NaN, moment: 'drop', own: true, moveBeats: 1 },
    { exit: 3, moment: 'break', own: true, moveBeats: 0 },
    { arrive: -2, moment: 'return', own: true, moveBeats: NaN },
    { arrive: 0.5, moment: 'phrase', own: true, moveBeats: Infinity },
    { exit: 0.5, moment: null, own: true, moveBeats: -4 },
  ];
  for (const change of rows) {
    const s = pinned();
    s.update(at(128, 20, 1 / 60, change));
    const u = ownUniforms(s);
    const bad = Object.keys(u).filter(function (k) { return u[k].some(function (x) { return !Number.isFinite(x); }); });
    assert.deepEqual(bad, [], JSON.stringify(change));
    assert.ok(u.uDusk[3] >= 0.06 && u.uDusk[3] <= 0.3 && u.uDusk[1] >= 0 && u.uDusk[1] <= 1, JSON.stringify(change) + ' ' + u.uDusk);
  }
});
