// Zoom Through's own exit and entrance (transitions-interface.md): the nest's light drawn back into the core and
// poured back out of it. With AT_REST, or while another show's move plays (own false), its uniforms are its usual
// ones; an exit run 0 to 0.6 and back to 0 (and an entrance 0 to 0.4 and back) leaves it in the same state as never
// having moved, frame for frame; a whole exit and a whole entrance are finite and bounded at 120, 128, 140 and 174
// BPM, with a frame of dt 0 and a stall; the light's front never steps back while the move goes on; and the
// declared moves are the ones the engine plays as its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// The scene builds a fine distance field from the shared logo texture's canvas at start-up: a small logo-ish
// raster (a bar with a gap) is enough for the uniforms under test.
class FakeCtx {
  constructor(private w: number, private h: number) {}
  drawImage(): void { /* */ }
  getImageData(): { data: Uint8ClampedArray } {
    const d = new Uint8ClampedArray(this.w * this.h * 4);
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const on = y > 3 && y < this.h - 4 && (x < this.w * 0.45 || x > this.w * 0.55);
        d[(y * this.w + x) * 4] = on ? 255 : 0;
      }
    }
    return { data: d };
  }
}
class FakeCanvas {
  width = 0; height = 0;
  getContext(): FakeCtx { return new FakeCtx(this.width, this.height); }
}
(globalThis as unknown as { document: unknown }).document = { createElement: function () { return new FakeCanvas(); } };

import { AT_REST, Frame, Moment, Scene, ShaderScene, U } from '../src/visualizer/scene';
import { infiniteZoom, OUT_FLARE, OUT_FROM, OUT_TO } from '../src/visualizer/scenes/zoom-through';
import { plan } from '../src/visualizer/transitions';

U.uLogo.value = { image: { width: 64, height: 16 } } as unknown as THREE.Texture;

type Audio = Frame['audio'];
function colors() {
  return { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.2, 0.6, 1), c: new THREE.Color(0.05, 0.1, 0.4) };
}
function audio(over: Record<string, unknown> = {}): Audio {
  return Object.assign({
    time: 10, dt: 1 / 60, bpm: 128, beatPos: 20, beatPhase: 0, beatIndex: 20, beatInBar: 0, barPhase: 0,
    beat: 1, kick: 1, bass: 0.6, mid: 0.5, high: 0.5, level: 0.5, intensity: 0.9, dropFlash: 0,
    micState: 'live', hasSignal: true, locked: true, confidence: 1, breakdown: false,
    onBeat: true, onKick: true, onBar: true, onPhrase: false, onDrop: false, onBreakdown: false,
  }, over) as Audio;
}

/** Every number a uniform of the scene holds, by name (the scene's own and the ones it sets; not uSeed, which
 *  enter() draws at random, so two instances differ in it from the start). */
function snap(s: ShaderScene): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const k of Object.keys(s.material.uniforms)) {
    if (k === 'uSeed') continue;
    const v = s.material.uniforms[k].value as unknown;
    if (typeof v === 'number') out[k] = [v];
    else if (v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4) out[k] = v.toArray();
    else if (v instanceof THREE.Matrix3) out[k] = Array.from(v.elements);
  }
  return out;
}
function allFinite(u: Record<string, number[]>): string[] {
  return Object.keys(u).filter((k) => u[k].some((n) => !Number.isFinite(n)));
}

/** The music at frame k of a run: 60 frames a second at `bpm`, a beat clock that runs on. */
interface Clock { t: number; beatPos: number; travel: number }
function step(c: Clock, dt: number, bpm: number, inten: number): Audio {
  c.t += dt;
  c.beatPos += dt * bpm / 60;
  c.travel += dt * bpm / 60 * Math.min(1, 0.12 + 0.9 * inten);
  const bi = Math.floor(c.beatPos), ph = c.beatPos - bi;
  return audio({ time: c.t, dt, bpm, beatPos: c.beatPos, beatPhase: ph, beatIndex: bi, beatInBar: bi % 4,
    barPhase: ((bi % 4) + ph) / 4, intensity: inten, kick: Math.exp(-ph * 6), beat: Math.exp(-ph * 4),
    onBeat: false, onKick: false });
}
function frame(a: Audio, c: Clock, variant: number, move: Partial<Frame>): Frame {
  return Object.assign({ audio: a, t: c.t, beats: c.beatPos, travel: c.travel, dt: a.dt, colors: colors(), variant }, AT_REST, move);
}

test('Zoom Through declares its own moves: the light drawn into the core at a breakdown and a return, poured out on a drop, a return and a phrase', function () {
  const zt = infiniteZoom() as Scene;
  const plain = { name: 'Other', kind: 'peak', moves: undefined } as unknown as Scene;
  const rnd = function () { return 0.3; };
  const ex = plan('break', zt, plain, rnd, null);
  assert.ok(ex.outOwn && ex.out >= 8 && ex.style === 'fade', 'its exit at a breakdown is its own, slow, over a fade: ' + JSON.stringify(ex));
  const back = plan('return', zt, plain, rnd, null);
  assert.ok(back.outOwn && back.style === 'fade', 'its exit at a return is its own');
  const ph = plan('phrase', zt, plain, rnd, null);
  assert.ok(!ph.outOwn && ph.style === 'zoom-through', 'at a phrase it leaves through the set\'s zoom-through');
  const drop = plan('drop', plain, zt, rnd, null);
  assert.ok(drop.inOwn && drop.style === 'cut' && drop.beats <= 1, 'its drop entrance is its own, a cut, inside one beat: ' + JSON.stringify(drop));
  for (const m of ['return', 'phrase'] as Moment[]) {
    const p = plan(m, plain, zt, rnd, null);
    assert.ok(p.inOwn && p.style === 'fade', 'its entrance at a ' + m + ' is its own');
  }
});

test('Zoom Through: an own exit changes its picture (the light goes in), at rest the move\'s uniforms are home', function () {
  const s = infiniteZoom();
  s.enter();
  const c: Clock = { t: 10, beatPos: 40, travel: 30 };
  s.update(frame(step(c, 1 / 60, 128, 0.9), c, 0, {}));
  const rest = snap(s);
  assert.deepEqual(rest.uOut.slice(2), [0, 0], 'no flare and no move at rest');
  s.update(frame(step(c, 1 / 60, 128, 0.9), c, 0, { exit: 0.5, own: true, moment: 'break', moveBeats: 12 }));
  const mid = snap(s);
  assert.ok(mid.uOut[3] === 0.5 && mid.uOut[2] > 0, 'half way, the move is drawn: ' + mid.uOut);
  assert.equal(mid.uFoc[0], rest.uFoc[0], 'an exit leaves the lens alone');
  s.update(frame(step(c, 1 / 60, 128, 0.9), c, 0, { arrive: 0.5, own: true, moment: 'phrase', moveBeats: 3 }));
  assert.ok(snap(s).uFoc[0] < rest.uFoc[0], 'half way into an entrance the lens is still wider than the usual one');
});

/** Two instances fed the same music: `moving` with a change of fields per frame, `still` at rest. */
function twins(bpm: number, frames: number, move: (k: number) => Partial<Frame>): { diverged: number[]; after: number } {
  const moving = infiniteZoom(), still = infiniteZoom();
  moving.enter(); still.enter();
  const cm: Clock = { t: 10, beatPos: 64.3, travel: 50.2 }, cs: Clock = { t: 10, beatPos: 64.3, travel: 50.2 };
  const diverged: number[] = [];
  let after = -1;
  for (let k = 0; k < frames; k++) {
    const variant = k < frames / 2 ? 1 : 2;   // a phrase's new variant lands mid-run, in both
    const inten = 0.9 - 0.6 * Math.min(1, k / 200);
    const am = step(cm, 1 / 60, bpm, inten), as = step(cs, 1 / 60, bpm, inten);
    const mv = move(k);
    moving.update(frame(am, cm, variant, mv));
    still.update(frame(as, cs, variant, {}));
    const same = JSON.stringify(snap(moving)) === JSON.stringify(snap(still));
    if (!same) diverged.push(k);
    if (mv.own === undefined && after < 0) after = k;
  }
  return { diverged, after };
}

test('Zoom Through: an exit run 0 to 0.6 and back to 0 ends exactly where never having moved would, frame for frame', function () {
  for (const bpm of [120, 128, 140, 174]) {
    // 12 beats of exit at the music's rate to 0.6, then called off: back to 0 within 4 beats, then at rest
    const perBeat = 60 / bpm * 60;
    const up = Math.round(0.6 * 12 * perBeat), down = Math.round(4 * perBeat);
    const r = twins(bpm, up + down + 240, function (k) {
      if (k < up) return { exit: (k + 1) / up * 0.6, own: true, moment: 'break', moveBeats: 12 };
      if (k < up + down) return { exit: 0.6 * (1 - (k - up + 1) / down), own: true, moment: 'break', moveBeats: 12 };
      return {};
    });
    assert.ok(r.diverged.length > 0, 'the exit was drawn at ' + bpm);
    assert.ok(r.diverged.every((k) => k < up + down - 1), 'at ' + bpm + ' BPM the picture differs after the exit ran back, at frames ' +
      r.diverged.filter((k) => k >= up + down - 1).slice(0, 5));
  }
});

test('Zoom Through: an entrance run 0 to 0.4 and back to 0, then brought back at rest, is as if it never moved, frame for frame', function () {
  for (const bpm of [120, 128, 140, 174]) {
    const perBeat = 60 / bpm * 60;
    const up = Math.round(0.4 * 3 * perBeat), down = Math.round(2 * perBeat);
    const r = twins(bpm, up + down + 240, function (k) {
      if (k < up) return { arrive: (k + 1) / up * 0.4, own: true, moment: 'return', moveBeats: 3 };
      if (k < up + down) return { arrive: 0.4 * (1 - (k - up + 1) / down), own: true, moment: 'return', moveBeats: 3 };
      return {};
    });
    assert.ok(r.diverged.length > 0, 'the entrance was drawn at ' + bpm);
    assert.ok(r.diverged.every((k) => k < up + down), 'at ' + bpm + ' BPM the picture differs after the entrance ran back, at frames ' +
      r.diverged.filter((k) => k >= up + down).slice(0, 5));
  }
});

test('Zoom Through: while another show\'s move plays (own false) its picture is its usual one, whatever exit and arrive say', function () {
  const r = twins(128, 600, function (k) {
    return { exit: (k % 97) / 96, arrive: 1 - (k % 61) / 60, own: false, moment: k % 2 ? 'phrase' : 'break', moveBeats: 8 };
  });
  assert.deepEqual(r.diverged, []);
});

/** One whole own move at `bpm` (exit: g 0 to 1; entrance: arrive 0 to 1), with one frame of dt 0 and one stall. */
function whole(bpm: number, side: 'exit' | 'arrive', moment: Moment, beats: number) {
  const s = infiniteZoom();
  s.enter();
  const c: Clock = { t: 5, beatPos: 31.7, travel: 22.1 };
  const fronts: number[] = [], focs: number[] = [], bad: string[] = [];
  let lo = Infinity, hi = -Infinity, focLo = Infinity, focHi = -Infinity;
  let pos = 0;
  for (let k = 0; pos < beats && k < 100000; k++) {
    const dt = k === 20 ? 0 : k === 40 ? 0.7 : 1 / 60;    // a frame of dt 0, then a stall of 0.7 s
    const a = step(c, dt, bpm, side === 'exit' ? 0.4 : 0.95);
    if (k === 20) a.dt = 0;
    pos = Math.min(beats, pos + dt * bpm / 60);
    const v = pos / beats;
    s.update(frame(a, c, 3, side === 'exit' ? { exit: v, own: true, moment, moveBeats: beats } : { arrive: v, own: true, moment, moveBeats: beats }));
    const u = snap(s);
    bad.push(...allFinite(u));
    fronts.push(u.uOut[0]);
    focs.push(u.uFoc[0]);
    lo = Math.min(lo, ...u.uOut); hi = Math.max(hi, ...u.uOut);
    focLo = Math.min(focLo, u.uFoc[0]); focHi = Math.max(focHi, u.uFoc[0]);
  }
  return { s, fronts, focs, bad, lo, hi, focLo, focHi };
}

test('Zoom Through: a whole exit and a whole entrance are finite and bounded at 120, 128, 140 and 174 BPM, with dt 0 and a stall', function () {
  const cases: Array<['exit' | 'arrive', Moment, number]> = [['exit', 'break', 12], ['exit', 'return', 3], ['arrive', 'drop', 1], ['arrive', 'return', 3], ['arrive', 'phrase', 3]];
  for (const bpm of [120, 128, 140, 174]) {
    for (const [side, moment, beats] of cases) {
      const w = whole(bpm, side, moment, beats);
      const at = bpm + ' BPM, ' + side + ' at a ' + moment;
      assert.deepEqual([...new Set(w.bad)], [], at + ': every uniform finite');
      assert.ok(w.lo >= OUT_FROM && w.hi <= OUT_TO, at + ': the move\'s uniforms inside their range: ' + w.lo + '..' + w.hi);
      assert.ok(w.focLo >= 1.2 * 0.8 - 1e-9 && w.focHi <= 1.2 + 1e-9, at + ': the lens inside its range: ' + w.focLo + '..' + w.focHi);
      // the drawn front goes one way only while the move goes on: in for an exit, out for an entrance; and the
      // flight is never drawn backwards: an exit leaves the lens alone, an entrance only closes it (a push in)
      for (let i = 1; i < w.fronts.length; i++) {
        const d = w.fronts[i] - w.fronts[i - 1];
        assert.ok(side === 'exit' ? d >= 0 : d <= 0, at + ': the light\'s front stepped back at frame ' + i);
        const dl = w.focs[i] - w.focs[i - 1];
        assert.ok(side === 'exit' ? dl === 0 : dl >= 0, at + ': the lens opened (the flight drawn backwards) at frame ' + i);
      }
      const end = snap(w.s);
      if (side === 'exit') assert.deepEqual(end.uOut.slice(2), [OUT_FLARE, 1], at + ': the exit ends with the light all the way in');
      else assert.deepEqual(end.uOut.slice(2), [0, 0], at + ': the entrance ends at rest, exactly');
    }
  }
});

test('Zoom Through: a bad change value (NaN, out of range) draws as no move or a whole one, never a NaN', function () {
  const rows: Array<[string, Partial<Frame>, number]> = [
    ['exit NaN', { exit: NaN, arrive: 1, own: true }, 0],
    ['arrive NaN', { exit: 0, arrive: NaN, own: true }, 0],
    ['exit past 1', { exit: 3, own: true }, 1],
    ['arrive below 0', { exit: 0, arrive: -2, own: true }, 1],
    ['exit below 0', { exit: -1, arrive: 1, own: true }, 0],
  ];
  for (const [name, mv, g] of rows) {
    const s = infiniteZoom();
    s.enter();
    const c: Clock = { t: 1, beatPos: 3, travel: 2 };
    s.update(frame(step(c, 1 / 60, 128, 0.9), c, 0, mv));
    const u = snap(s);
    assert.deepEqual(allFinite(u), [], name);
    assert.equal(u.uOut[3], g, name);
  }
});
