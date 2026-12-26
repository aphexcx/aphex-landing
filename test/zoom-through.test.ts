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
import { giantAt, giantHalf, Glide, infiniteZoom, LIT, OUT_FLARE, OUT_FROM, OUT_TO, Pose, poseOf, scaleAt } from '../src/visualizer/scenes/zoom-through';
import { Webb, webbAt } from '../src/visualizer/scenes/zoom-through-webb';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';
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
  return Object.assign({ audio: a, t: c.t, beats: c.beatPos, travel: c.travel, dt: a.dt, colors: colors(), variant, story: STORY_AT_REST }, AT_REST, move);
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
  assert.ok(ph.outOwn && ph.out === ex.out && ph.outMoment === 'break', 'between two tracks it leaves by the same slow exit');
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
function twins(bpm: number, frames: number, move: (k: number) => Partial<Frame>): { diverged: number[] } {
  const moving = infiniteZoom(), still = infiniteZoom();
  moving.enter(); still.enter();
  const cm: Clock = { t: 10, beatPos: 64.3, travel: 50.2 }, cs: Clock = { t: 10, beatPos: 64.3, travel: 50.2 };
  const diverged: number[] = [];
  for (let k = 0; k < frames; k++) {
    const variant = k < frames / 2 ? 1 : 2;   // a phrase's new variant lands mid-run, in both
    const inten = 0.9 - 0.6 * Math.min(1, k / 200);
    const am = step(cm, 1 / 60, bpm, inten), as = step(cs, 1 / 60, bpm, inten);
    const mv = move(k);
    moving.update(frame(am, cm, variant, mv));
    still.update(frame(as, cs, variant, {}));
    const same = JSON.stringify(snap(moving)) === JSON.stringify(snap(still));
    if (!same) diverged.push(k);
  }
  return { diverged };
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

// ---- The story: into the light ----

const FPS = 60;
/** One frame of `chapter`, `inn` beats into it (`len` beats long; null: nobody knows, as from the microphone). */
function told(chapter: Chapter, inn: number, len: number | null, drops: number): Story {
  return Object.assign({}, STORY_AT_REST, {
    chapter, beatsIn: inn, p: len ? Math.min(1, inn / len) : 1 - Math.exp(-inn / 40), beatsLeft: len ? Math.max(0, len - inn) : null, drops,
    source: len ? 'decks' : 'microphone',
  }) as Story;
}
const LOUD: Record<Chapter, number> = { intro: 0.7, groove: 1, breakdown: 0.12, build: 0.5, drop: 1, peak: 1, outro: 0.7 };

/** Plays chapters one after the other through a scene, a frame at a time. */
class Player {
  s = infiniteZoom();
  c: Clock = { t: 10, beatPos: 64, travel: 30 };
  drops = 0;
  /** The beat the music's phrases count from (the detector puts it on a drop's downbeat). */
  origin = 0;
  variant: number | null = null;
  constructor(public bpm = 138) { this.s.enter(); }
  /** `beats` of a chapter that is `len` long, from `from` beats into it; `each` sees every frame. */
  play(chapter: Chapter, beats: number, len: number | null, each?: (u: Record<string, number[]>, inn: number) => void, from = 0): this {
    if (chapter === 'drop') this.drops++;
    const n = Math.round(beats * 60 / this.bpm * FPS);
    for (let i = 0; i < n; i++) {
      const a = step(this.c, 1 / FPS, this.bpm, LOUD[chapter]);
      if (chapter === 'breakdown') a.kick = 0;
      a.beatIndex -= this.origin;
      a.beatInBar = ((a.beatIndex % 4) + 4) % 4;
      a.barPhase = (a.beatInBar + a.beatPhase) / 4;
      const inn = from + i * this.bpm / 60 / FPS;
      this.s.update(frame(a, this.c, this.variant === null ? Math.floor(this.c.beatPos / 16) : this.variant, { story: told(chapter, inn, len, this.drops) }));
      if (each) each(snap(this.s), inn);
    }
    return this;
  }
}
/** How far apart two zooms are: the uniform wraps at 1024 logos. */
function zoomStep(a: number, b: number): number { const d = b - a; return d - 1024 * Math.round(d / 1024); }
/** Half the width on screen (in screen heights) of the first logo ahead of us that is not yet past `max`. */
function halfWidth(u: Record<string, number[]>, layer: number): number {
  const z = u.uZoom[0], sg = scaleAt(z - Math.floor(z)) * Math.pow(6, -layer);
  return sg < 1 ? u.uFoc[0] * sg / (1 - sg) : Infinity;
}

test('Zoom Through draws its own story and its own drop', function () {
  assert.deepEqual((infiniteZoom() as unknown as { story: unknown }).story, { drop: 'own' });
});

test('Zoom Through: any chapter can follow any other at any moment, with no jump in the picture; only the drop cuts, under its burst', function () {
  // The most each number may move in one frame at 138 BPM and 60 frames a second (its own glide, its beat and its flow)
  const most: Array<[string, number, number]> = [
    ['uCamM', -1, 0.06], ['uFoc', 0, 0.01], ['uLight', 0, 0.2], ['uLight', 2, 0.05], ['uLight', 3, 0.05], ['uCore', 0, 0.03], ['uCore', 1, 0.05],
    ['uHall', 0, 0.08], ['uGiant', 0, 0.03], ['uGiant', 1, 0.1], ['uLad', 0, 0.05], ['uLad', 2, 0.05],
    ['uBody', 0, 0.05], ['uBody', 1, 0.05], ['uBody', 2, 0.05], ['uFall', 1, 0.05], ['uFall', 2, 0.05], ['uGiant', 2, 0.02],
  ];
  for (const from of CHAPTERS) {
    for (const to of CHAPTERS) {
      if (to === 'drop') continue;
      for (const cut of [3.3, 21]) { // out of a chapter that has hardly begun (its own glide still runs), and of a settled one
        const pl = new Player();
        pl.play('groove', 5, 64).play(from, cut, 64);
        let last = snap(pl.s);
        pl.play(to, 20, 64, function (u, inn) {
          for (const [name, i, lim] of most) {
            const d = i < 0 ? Math.max(...u[name].map((x, j) => Math.abs(x - last[name][j]))) : Math.abs(u[name][i] - last[name][i]);
            assert.ok(d <= lim, from + ' (' + cut + ' beats) to ' + to + ', ' + inn.toFixed(2) + ' beats in: ' + name + '[' + i + '] moves ' + d.toFixed(4) + ' in a frame');
          }
          const dz = Math.abs(zoomStep(last.uZoom[0], u.uZoom[0]));
          assert.ok(dz <= 0.2, from + ' (' + cut + ') to ' + to + ', ' + inn.toFixed(2) + ' beats in: the fall jumps ' + dz.toFixed(3) + ' logos');
          last = u;
        });
      }
    }
  }
});

test('Zoom Through: the drop lands from every chapter: the giant logo stands across the screen on its first frame, and stays through the peak', function () {
  U.uRes.value.set(1920, 1080);
  for (const from of CHAPTERS) {
    const pl = new Player();
    pl.play('groove', 5, 64).play(from, 9.7, 64);
    let first = true;
    pl.play('drop', 16, 16, function (u, inn) {
      const w = 2 * halfWidth(u, 0) / (16 / 9);
      if (first) {
        assert.ok(u.uCore[2] > 1.2, 'the burst is at its height on the first frame');
        assert.equal(u.uGiant[0], 1, 'the letters are open');
      }
      assert.ok(w > 0.85 && w < 1.2, 'from ' + from + ', ' + inn.toFixed(2) + ' beats in: the logo is ' + w.toFixed(2) + ' of the screen wide');
      first = false;
    });
    // in the peak it stays, but where we fall through it: then we are on our way to the next one for three bars
    let away = 0, n = 0;
    let since = 0;
    pl.play('peak', 96, 96, function (u, inn) {
      const w = 2 * halfWidth(u, 0) / (16 / 9);
      n++;
      if (!(w > 0.8 && w < 1.2)) { away++; assert.ok(inn - since < 13, 'it is away since beat ' + since.toFixed(1)); } else since = inn;
    });
    assert.ok(away / n > 0.2 && away / n < 0.4, 'the giant logo is away ' + (100 * away / n).toFixed(1) + '% of the peak');
  }
});

test('Zoom Through: on every second phrase of a peak we fall through the giant logo, never otherwise', function () {
  const pl = new Player();
  pl.play('drop', 16, 16);
  const at: number[] = [];
  let last = Math.floor(snap(pl.s).uZoom[0]);
  pl.play('peak', 128, 128, function (u, inn) { const z = Math.floor(u.uZoom[0]); if (z !== last) { at.push(inn); last = z; } });
  assert.equal(at.length, 4, 'falls at beats ' + at.map((x) => x.toFixed(1)));
  for (let i = 1; i < at.length; i++) assert.ok(Math.abs(at[i] - at[i - 1] - 32) < 0.2, 'every 32 beats');
});

test('Zoom Through: the burst is one hit: it only dies away, and a jump into the middle of a drop has none', function () {
  const pl = new Player();
  pl.play('build', 32, 32);
  let last = Infinity;
  pl.play('drop', 16, 16, function (u) { assert.ok(u.uCore[2] <= last); last = u.uCore[2]; });
  assert.ok(last < 1e-6);
  const late = new Player();
  late.play('groove', 8, 64).play('drop', 4, 16, function (u) { assert.ok(u.uCore[2] < 1e-6, 'no burst nine beats into a drop'); }, 9);
  for (const ch of CHAPTERS) {
    if (ch === 'drop') continue;
    new Player().play(ch, 6, 64, function (u) { assert.ok(u.uCore[2] < 1e-9 && u.uCore[3] === 99, 'no burst in the ' + ch); });
  }
});

test('Zoom Through: in the groove one logo passes on every bar line, and the fall never runs backwards', function () {
  for (const bpm of [120, 128, 140, 174]) {
    const pl = new Player(bpm);
    let last = NaN;
    pl.play('intro', 32, 32).play('groove', 80, 80, function (u, inn) {
      const z = u.uZoom[0];
      if (last === last) assert.ok(zoomStep(last, z) >= -1e-9, 'at ' + bpm + ' BPM, ' + inn.toFixed(2) + ' beats in, the fall runs back by ' + -zoomStep(last, z));
      last = z;
      const bar = pl.c.beatPos / 4, off = bar - Math.round(bar);
      // (once the way in has run out) a whole layer on the bar line: within a frame's fall of it
      if (inn > 9 && Math.abs(off) < 0.5 * bpm / 60 / FPS / 4) assert.ok(Math.abs(z - Math.round(z)) < 0.03, 'at ' + bpm + ' BPM a bar line finds the fall at ' + z.toFixed(3));
    });
  }
});

test('Zoom Through: a jump of the beat clock (a cue, a correction) in the groove moves nothing on screen at once', function () {
  for (const jump of [-37.3, -0.8, 0.7, 2.2, 250.5]) {
    const pl = new Player();
    pl.play('groove', 24, 128);
    let last = snap(pl.s).uZoom[0];
    pl.c.beatPos += jump;
    pl.play('groove', 24, 128, function (u, inn) {
      const d = zoomStep(last, u.uZoom[0]);
      assert.ok(d > -0.04 && d < 0.12, 'a jump of ' + jump + ' beats, ' + inn.toFixed(2) + ' beats later: the fall moves ' + d.toFixed(3));
      last = u.uZoom[0];
    }, 24);
  }
});

test('Zoom Through: in the build each logo comes faster than the last and the light only grows', function () {
  const pl = new Player();
  pl.play('groove', 16, 64).play('breakdown', 32, 32);
  const passes: number[] = [];
  let last = NaN, light = 0, fell = 0;
  pl.play('build', 64, 64, function (u, inn) {
    const z = u.uZoom[0];
    if (last === last) {
      assert.ok(zoomStep(last, z) >= -1e-9, 'it never falls back');
      fell += zoomStep(last, z);
      if (Math.floor(z) !== Math.floor(last)) passes.push(inn);
    }
    last = z;
    if (inn > 8) { const r = u.uLight[2]; assert.ok(r <= 0.25 + 1e-9, 'the stars go'); }
    const p = poseOf(told('build', inn, 64, 0));
    assert.ok(p.core >= light, 'the light grows'); light = p.core;
  });
  assert.ok(passes.length > 22 && fell > 22, passes.length + ' logos');
  const gaps = passes.slice(1).map((x, i) => x - passes[i]);
  const mean = (g: number[]) => g.reduce((a, b) => a + b, 0) / g.length;
  assert.ok(mean(gaps.slice(0, 5)) > 2.5 * mean(gaps.slice(-5)), 'the first gaps against the last: ' + mean(gaps.slice(0, 5)).toFixed(2) + ', ' + mean(gaps.slice(-5)).toFixed(2));
  assert.ok(Math.min(...gaps) > 0.9, 'never faster than the beat: ' + Math.min(...gaps).toFixed(2));
  // each goes by on a beat (a frame is 0.04 of one), once the way out of the breakdown is over
  const late = passes.filter((x) => x > 8);
  for (const x of late) assert.ok(Math.abs(x - Math.round(x)) < 0.06, 'a logo goes by at beat ' + x.toFixed(2));
  for (let i = 1; i < gaps.length; i++) if (passes[i] > 8) assert.ok(gaps[i] <= gaps[i - 1] + 0.1, 'none comes slower than the one before: ' + gaps.map((g) => g.toFixed(1)).join(' '));
});

test('Zoom Through: in the outro the logos shrink away, small and for as long as it is held', function () {
  U.uRes.value.set(1920, 1080);
  const pl = new Player();
  pl.play('drop', 16, 16).play('peak', 32, 32);
  let last = NaN, back = 0;
  pl.play('outro', 64, 64, function (u) { if (last === last) { back += zoomStep(last, u.uZoom[0]); } last = u.uZoom[0]; });
  assert.ok(back < -4, 'it falls back ' + back.toFixed(1) + ' logos');
  pl.play('outro', 600, 64, function (u) {
    assert.deepEqual(allFinite(u), []);
    // the biggest logo that is lit (the front at 0.85, half lit there) is small on the screen
    assert.ok(u.uLight[0] > 0.8, 'only the logos far ahead are lit');
  }, 64);
  assert.ok(2 * halfWidth({ uZoom: [0.05], uFoc: [1.05] }, 0) / (16 / 9) < 0.55, 'a logo there is about half the screen wide');
});

test('Zoom Through: every chapter can be held for four minutes, with and without a known length: finite, bounded, and moving on every beat', function () {
  for (const len of [32, null]) {
    for (const ch of CHAPTERS) {
      const pl = new Player();
      pl.play('groove', 4, 64);
      let prev = snap(pl.s), still = 0, worst = 0;
      pl.play(ch, 560, len, function (u, inn) {
        assert.deepEqual(allFinite(u), [], ch + ' at ' + inn);
        const moves = Object.keys(u).some((k) => ['uTime', 'uBeats', 'uTravel', 'uPhase'].indexOf(k) < 0 && u[k].some((x, i) => Math.abs(x - prev[k][i]) > 1e-5));
        still = moves ? 0 : still + 1;
        worst = Math.max(worst, still);
        prev = u;
        assert.ok(u.uCore[0] < 0.45 && u.uHall[0] <= 1.0001 && u.uGiant[0] <= 1.0001 && u.uLad[0] <= 1.0001);
      });
      assert.ok(worst < 4, ch + ' stands still for ' + worst + ' frames');
    }
  }
});

test('Zoom Through: a chapter with bad numbers (no length, NaN, a build of no beats) still draws', function () {
  for (const ch of CHAPTERS) {
    for (const bad of [{ p: NaN }, { p: -1 }, { p: 7 }, { beatsIn: NaN }, { beatsIn: -3 }, { drops: NaN }]) {
      const p = poseOf(Object.assign({}, told(ch, 3, 16, 1), bad));
      for (const k of Object.keys(p)) assert.ok(Number.isFinite((p as unknown as Record<string, number>)[k]), ch + ' ' + JSON.stringify(bad) + ': ' + k);
    }
  }
});

test('Zoom Through: a second and a third time round the story is bigger', function () {
  const at = (ch: Chapter, drops: number) => poseOf(told(ch, 12, 16, drops));
  assert.equal(at('breakdown', 0).wide, 0, 'one ladder before the first drop');
  assert.ok(at('breakdown', 1).wide > 0.5 && at('breakdown', 2).wide > at('breakdown', 1).wide);
  assert.ok(at('build', 1).core > at('build', 0).core && at('build', 2).core > at('build', 1).core);
  assert.ok(at('peak', 2).hall > at('peak', 1).hall);
});

test('Zoom Through: its own exit takes the light from every chapter', function () {
  for (const ch of CHAPTERS) {
    const pl = new Player();
    pl.play('groove', 4, 64).play(ch, 14, 64);
    const u0 = snap(pl.s);
    pl.s.update(frame(step(pl.c, 1 / FPS, 138, 0.8), pl.c, 0, { exit: 1, own: true, moment: 'break', moveBeats: 12, story: told(ch, 14, 64, 1) }));
    const u = snap(pl.s);
    assert.ok(Math.abs(u.uOut[0] - OUT_TO) < 1e-9, 'in the ' + ch + ' the front is past everything');
    assert.ok(Math.abs(zoomStep(u0.uZoom[0], u.uZoom[0])) < 0.1, 'and the picture is where it was');
  }
});

test('Zoom Through: the numbers the shader and the scene share are the same ones', function () {
  const src = infiniteZoom().material.fragmentShader;
  const num = (re: RegExp) => { const m = re.exec(src); assert.ok(m, String(re)); return parseFloat(m![1]); };
  assert.ok(Math.abs(scaleAt(1) / scaleAt(0) - num(/const float S = ([\d.]+);/)) < 1e-12);
  assert.ok(Math.abs(num(/const float LNS = ([\d.]+);/) - Math.log(num(/const float S = ([\d.]+);/))) < 1e-7);
  // the next logo sits whole in the gap: between the crossbar's top (0.04) and the top squares' feet (0.12)
  const ol = num(/const vec2 OL = vec2\(0\.0, ([\d.]+)\);/), nest = scaleAt(1) / scaleAt(0);
  assert.ok(ol - (0.2 + ol) / nest > 0.044 && ol + (0.2 - ol) / nest < 0.116, 'the logo in the gap touches it');
  assert.ok(Math.abs(scaleAt(1) - 1 / (num(/const float A = ([\d.]+);/) - num(/const float TH = ([\d.]+);/))) < 1e-12);
  assert.ok(LIT + 0.4 < 0 && OUT_FROM + 0.7 < 0, 'at rest both fronts are nearer than every logo drawn');
  for (const w of [16 / 9, 4 / 3, 2.4, 4]) {
    const half = giantHalf(w), sg = scaleAt(giantAt(w, 1.05));
    assert.ok(Math.abs(1.05 * sg / (1 - sg) - half) < 1e-9 && half <= 0.46 * w + 1e-9 && half * 0.42 < 0.9, 'the giant logo fits a screen of ' + w);
  }
});

test('Zoom Through: bars count from the drop: after one on an odd beat of the clock the logos still pass on the bar line', function () {
  const pl = new Player();
  pl.play('groove', 27, 64);
  pl.origin = Math.round(pl.c.beatPos);
  pl.play('drop', 16, 16).play('peak', 16, 64);
  let seen = 0;
  pl.play('groove', 40, 64, function (u, inn) {
    const bar = (pl.c.beatPos - pl.origin) / 4;
    if (inn > 9 && Math.abs(bar - Math.round(bar)) < 0.004) { seen++; assert.ok(Math.abs(u.uZoom[0] - Math.round(u.uZoom[0])) < 0.03, 'on a bar line the fall is at ' + u.uZoom[0].toFixed(3)); }
  });
  assert.ok(seen >= 5, seen + ' bar lines');
});

test('Zoom Through: a DJ loops the last two beats of the build: the fall goes on, the light stays in its range, the drop still lands', function () {
  const pl = new Player();
  pl.play('breakdown', 32, 32).play('build', 32, 32);
  const lo = poseOf(told('build', 29, 32, 0)).core, hi = poseOf(told('build', 32, 32, 0)).core;
  let last = snap(pl.s).uZoom[0];
  for (let i = 0; i < 8; i++) {
    pl.play('build', 2, 32, function (u) {
      const d = zoomStep(last, u.uZoom[0]);
      assert.ok(d >= -1e-9 && d < 0.1, 'loop ' + i + ': the fall moves ' + d.toFixed(3));
      last = u.uZoom[0];
      assert.ok(u.uCore[0] > lo * 0.99 && u.uCore[0] < hi * 1.11, 'loop ' + i + ': the light is ' + u.uCore[0].toFixed(3));
    }, 30);
  }
  pl.play('drop', 1, 16, function (u, inn) { if (inn === 0) assert.ok(u.uCore[2] > 1.2 && u.uGiant[0] === 1); });
});

test('Zoom Through: no strobe: a loop of the drop\'s first beat, or of half of it, gives a burst every eight beats at the most', function () {
  for (const loop of [0.5, 1, 2]) {
    const pl = new Player();
    pl.play('build', 16, 16);
    let last = 0;
    const hits: number[] = [];
    let beat = 0;
    for (let i = 0; i < 32 / loop; i++) {
      pl.play('drop', loop, 16, function (u, inn) { if (u.uCore[2] > last + 0.1) hits.push(beat + inn); last = u.uCore[2]; });
      beat += loop;
    }
    assert.ok(hits.length >= 1 && hits.length <= 5, hits.length + ' bursts in 32 beats of a ' + loop + ' beat loop');
    for (let i = 1; i < hits.length; i++) assert.ok(hits[i] - hits[i - 1] > 7.5, 'two bursts ' + (hits[i] - hits[i - 1]).toFixed(2) + ' beats apart');
  }
});

test('Zoom Through: on the way from one chapter to another nothing leaves the range between the two', function () {
  for (const from of CHAPTERS) {
    for (const to of CHAPTERS) {
      for (const len of [2, 64]) { // a chapter of two beats runs through the whole of its own course meanwhile
        const g = new Glide();
        const a = told(from, 7, 64, 1);
        g.step(a, 0, false, true);
        const start = Object.assign({}, g.shown) as unknown as Record<string, number>;
        const lo = Object.assign({}, start), hi = Object.assign({}, start);
        for (let i = 0; i < 400; i++) {
          const b = told(to, i / 25, len, 1);
          const t = poseOf(b) as unknown as Record<string, number>;
          const o = g.step(b, 1 / 25, i === 0 && to !== from, false) as unknown as Record<string, number>;
          for (const k of Object.keys(t)) {
            lo[k] = Math.min(lo[k], t[k]); hi[k] = Math.max(hi[k], t[k]);
            assert.ok(o[k] >= lo[k] - 1e-9 && o[k] <= hi[k] + 1e-9, from + ' to ' + to + ' of ' + len + ' beats: ' + k + ' is ' + o[k] + ', outside ' + lo[k] + '..' + hi[k]);
          }
        }
        assert.deepEqual(g.shown, poseOf(told(to, 399 / 25, len, 1)), from + ' to ' + to + ': in the end it is the chapter\'s own pose');
      }
    }
  }
});

test('Zoom Through: brought back, a scene that has been through anything shows what a new one shows, from its first frame', function () {
  for (const was of CHAPTERS) {
    for (const now of CHAPTERS) {
      const old = new Player(), young = new Player();
      old.play('groove', 9, 64).play('drop', 3, 16).play(was, 11.3, 64);
      old.s.enter();
      old.c = { t: 10, beatPos: 64, travel: 30 }; old.drops = 0;
      const seen: string[] = [];
      young.play(now, 6, 64, function (u) { seen.push(JSON.stringify(u)); });
      let i = 0;
      old.play(now, 6, 64, function (u) {
        const young1 = JSON.parse(seen[i]) as Record<string, number[]>;
        const off = Object.keys(u).filter((k) => u[k].some((x, j) => Math.abs(x - young1[k][j]) > 1e-9));
        assert.deepEqual(off, [], 'after the ' + was + ', frame ' + i + ' of the ' + now + ': ' + off.map((k) => k + ' ' + u[k] + ' for ' + young1[k]));
        i++;
      });
    }
  }
});

test('Zoom Through: stepped a frame at a time over every wrap of its clocks (forwards and backwards) no number of the picture jumps', function () {
  // The fall wraps at 1024 logos, the ladder's climb at 1024 rungs: the shader's ids repeat every 8, its smoke every 32 logos
  const src = infiniteZoom().material.fragmentShader;
  assert.ok(/mod\(id, 8\.0\)/.test(src) && /mod\(k, 64\.0\)/.test(src) && /mod\(seed, 16\.0\)/.test(src));
  assert.ok(/smoke\(bq, 2\.0 \* \(L \+ uZoom\)\)/.test(src) && 2048 % 64 === 0);
  // backwards through nought: an outro after a few beats of an intro
  const pl = new Player();
  pl.play('intro', 8, 64);
  let last = NaN, wrapped = 0;
  pl.play('outro', 40, 40, function (u) {
    const z = u.uZoom[0];
    assert.ok(z >= 0 && z < 1024);
    if (last === last) { if (Math.abs(z - last) > 500) wrapped++; assert.ok(Math.abs(zoomStep(last, z)) < 0.05); }
    last = z;
  });
  assert.ok(wrapped >= 1, 'it went back through nought');
});

test('Zoom Through: across the first and the last frame of its own exit and entrance, in every chapter, nothing switches', function () {
  // what the move itself draws with (the front, the lens, the sun, what is let through of the hit), a frame at a time
  for (const ch of CHAPTERS) {
    for (const side of ['exit', 'arrive'] as const) {
      const beats = side === 'exit' ? 12 : 3, n = Math.round(beats * 60 / 138 * FPS);
      const pl = new Player();
      pl.play('groove', 5, 64).play(ch, 14, 64);
      let last: Record<string, number[]> | null = side === 'exit' ? snap(pl.s) : null;
      for (let i = 0; i <= n + 2; i++) {
        const x = Math.min(1, i / n), a = step(pl.c, 1 / FPS, 138, LOUD[ch]);
        const done = side === 'arrive' && x === 1;
        pl.s.update(frame(a, pl.c, 0, Object.assign({ story: told(ch, 14 + i * 138 / 60 / FPS, 64, pl.drops) },
          done ? {} : side === 'exit' ? { exit: x } : { arrive: x }, done ? {} : { own: true, moment: 'break', moveBeats: beats }) as Partial<Frame>));
        const u = snap(pl.s);
        if (last) {
          const at = ch + ', ' + side + ' at ' + x.toFixed(2);
          assert.ok(Math.abs(u.uFoc[0] - last.uFoc[0]) < 0.02, at + ': the lens moves ' + (u.uFoc[0] - last.uFoc[0]).toFixed(3));
          assert.ok(Math.abs(u.uOut[0] - last.uOut[0]) < 0.75, at + ': the front moves ' + (u.uOut[0] - last.uOut[0]).toFixed(3));
          assert.ok(Math.abs(u.uOut[2] - last.uOut[2]) < 0.3, at + ': the flare moves ' + (u.uOut[2] - last.uOut[2]).toFixed(3));
          assert.ok(Math.abs(u.uCore[0] - last.uCore[0]) < 0.03 && Math.abs(u.uFall[3] - last.uFall[3]) < 0.05, at + ': the sun or the hit switches');
        }
        last = u;
      }
      if (side === 'exit') assert.ok(last!.uCore[0] < 0.04 && last!.uFall[3] === 0, ch + ': the exit leaves a point of light');
    }
  }
});

test('Zoom Through: the hall is dark only on the last half beat before a phrase, also from the drop into the peak: from the first beat on it only comes up', function () {
  const pl = new Player();
  pl.play('build', 16, 16).play('drop', 16, 16);
  let last = -1;
  pl.play('peak', 40, 64, function (u, inn) {
    const into = inn % 16;
    if (into < 1.4) assert.ok(u.uHall[0] >= last - 1e-9, inn.toFixed(2) + ' beats into the peak the hall goes down to ' + u.uHall[0].toFixed(2));
    if (into > 1.8 && into < 15.4) assert.ok(u.uHall[0] > 0.45, inn.toFixed(2) + ' beats into the peak the hall is at ' + u.uHall[0].toFixed(2));
    last = u.uHall[0];
  });
});

test('Zoom Through: a DJ who loops over a phrase line of the peak gets one new hall and one fall at the most, not one for every turn', function () {
  for (const [from, len] of [[15, 1], [31, 1], [15.25, 0.5], [30, 2], [28, 4], [16, 1], [32, 1], [32, 0.5], [12, 8]]) {
    const pl = new Player();
    pl.play('drop', 16, 16).play('peak', from, 128);
    const at = ' (a loop of ' + len + ' beats from beat ' + from + ')';
    let form = snap(pl.s).uForm[0], forms = 0, layer = Math.floor(snap(pl.s).uZoom[0]), falls = 0, dark = 0, n = 0;
    for (let i = 0; i < 32 / len; i++) {
      pl.variant = 100 + i; // every turn counts its phrase anew
      pl.play('peak', len, 128, function (u) {
        if (u.uForm[0] !== form) { forms++; form = u.uForm[0]; }
        if (Math.floor(u.uZoom[0]) !== layer) { falls++; layer = Math.floor(u.uZoom[0]); }
        n++;
        if (u.uHall[0] < 0.4) dark++;
      }, from);
    }
    assert.ok(forms <= 1, forms + ' new halls' + at);
    assert.ok(falls <= 1, falls + ' falls through the giant logo' + at);
    assert.ok(dark / n < 0.08, 'the hall is dark for ' + (100 * dark / n).toFixed(0) + '% of it' + at);
  }
});

test('Zoom Through: a drop that the microphone reports between two beats still unfolds on the beat', function () {
  for (const late of [0.4, 0.2, -0.3]) {
    const pl = new Player();
    pl.play('breakdown', 32, 32);
    pl.c.beatPos = Math.round(pl.c.beatPos) + late;
    let ring = 0, part = 0, form = -1, seen = 0;
    const on = (what: string, inn: number, want: number) => {
      const off = pl.c.beatPos - want - Math.round(pl.c.beatPos - want);
      seen++;
      assert.ok(off > -0.15 && off < 0.1, 'reported ' + late + ' of a beat off: ' + what + ' ' + inn.toFixed(2) + ' beats in is ' + off.toFixed(2) + ' off the beat');
    };
    pl.play('drop', 16, 16, function (u, inn) {
      if (inn < 1) assert.ok(inn > 0.1 || u.uCore[2] > 1, 'the burst is there at once');
      if (u.uRing[0] < ring - 1) on('a ring', inn, 0);
      ring = u.uRing[0];
      if (part < 1e-6 && u.uHall[0] > 1e-6) on('the hall', inn, 0);
      part = u.uHall[0];
    });
    form = snap(pl.s).uForm[0];
    const rest = snap(pl.s).uZoom[0];
    let fell = NaN;
    pl.play('peak', 40, 128, function (u, inn) {
      if (form >= 0 && u.uForm[0] !== form && inn > 1) on('a new hall', inn, 0);
      form = u.uForm[0];
      if (fell !== fell && zoomStep(rest, u.uZoom[0]) > 0.1) fell = inn;
    });
    assert.ok(Math.abs(fell - 17) < 1.3, 'the fall comes with the new hall, not at ' + fell.toFixed(1));
    assert.ok(seen >= 6, seen + ' things on the beat');
  }
});

test('Zoom Through: a cue into the middle of a drop glides there, with no burst and no cut', function () {
  for (const from of CHAPTERS) {
    if (from === 'drop') continue;
    const pl = new Player();
    pl.play('groove', 5, 64).play(from, 21, 64);
    let last = snap(pl.s);
    pl.play('drop', 6, 16, function (u, inn) {
      const at = from + ' to the drop\'s beat ' + inn.toFixed(2);
      for (const [name, i, lim] of [['uGiant', 0, 0.03], ['uHall', 0, 0.08], ['uLad', 0, 0.05], ['uLight', 0, 0.2], ['uCore', 0, 0.03]] as Array<[string, number, number]>) {
        assert.ok(Math.abs(u[name][i] - last[name][i]) <= lim, at + ': ' + name + '[' + i + '] moves ' + Math.abs(u[name][i] - last[name][i]).toFixed(3));
      }
      assert.ok(Math.max(...u.uCamM.map((x, j) => Math.abs(x - last.uCamM[j]))) <= 0.12, at + ': the camera jumps');
      assert.ok(u.uCore[2] < 1e-6, at + ': a burst');
      last = u;
    }, 9);
  }
});

test('Zoom Through: the giant logo stays whole on every shape of screen, on the kick too', function () {
  const size = U.uRes.value.clone();
  for (const [w, h] of [[1920, 1080], [1024, 768], [2560, 1080], [3200, 1080], [4320, 1080]]) {
    U.uRes.value.set(w, h);
    const pl = new Player();
    pl.play('build', 8, 8);
    let widest = 0;
    pl.play('drop', 16, 16, function (u) { widest = Math.max(widest, halfWidth(u, 0)); });
    assert.ok(2 * widest <= w / h, w + 'x' + h + ': it is ' + (200 * widest * h / w).toFixed(0) + '% of the width');
    assert.ok(widest * 0.42 < 0.8, w + 'x' + h + ': it is ' + (42 * widest).toFixed(0) + '% of the height');
    // the window the shader calls the giant logo by (m0, a half width) has it whole inside
    const src = pl.s.material.fragmentShader, m = /float stands = smoothstep\(([\d.]+), ([\d.]+), m0\) \* \(1\.0 - smoothstep\(([\d.]+), ([\d.]+), m0\)\)/.exec(src);
    assert.ok(m && widest <= parseFloat(m[3]), 'its light goes at a half width of ' + (m && m[3]) + ', it is ' + widest.toFixed(2));
  }
  U.uRes.value.copy(size);
});

test('Zoom Through: every uniform the scene feeds is read by its shader', function () {
  const s = infiniteZoom(), src = s.material.fragmentShader;
  const body = src.slice(src.indexOf('const float S ='));
  const own = Object.keys(s.material.uniforms).filter((k) => !(k in U) && k !== 'uSeed');
  assert.ok(own.length > 12);
  assert.deepEqual(own.filter((k) => !new RegExp('\\b' + k + '\\b').test(body)), []);
});

test('Zoom Through: the bar\'s flood of light comes on the bar line, and a DJ\'s roll over that line never makes it faster than the beat', function () {
  const pl = new Player();
  pl.play('groove', 12, 64);
  let last = snap(pl.s).uFall[0], t = 0;
  const at: number[] = [];
  const see = function (u: Record<string, number[]>): void { t += 138 / 60 / FPS; if (u.uFall[0] > last + 0.1) at.push(t); last = u.uFall[0]; };
  pl.play('groove', 12.1, 64, function (u) {
    see(u);
    if (at.length && at[at.length - 1] === t) assert.ok(Math.abs(pl.c.beatPos / 4 - Math.round(pl.c.beatPos / 4)) < 0.02, 'a flood off the bar line, at beat ' + pl.c.beatPos.toFixed(2));
  }, 12);
  assert.ok(at.length >= 3, at.length + ' floods in three bars');
  // now a roll: the last quarter beat of a bar and the first quarter of the next, again and again
  const home = Math.round(pl.c.beatPos / 4) * 4 + 4;
  at.length = 0;
  for (let i = 0; i < 24; i++) { pl.c.beatPos = home - 0.25; pl.play('groove', 0.5, 64, see, 27.75); }
  assert.ok(at.length >= 3, at.length + ' floods in the roll');
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] > 0.9, 'two floods ' + (at[i] - at[i - 1]).toFixed(2) + ' beats apart');
});

test('Zoom Through: a long chapter goes somewhere: early, in the middle and late it stands at another place, however long it is', function () {
  // what can be seen of it: the letters' fill, the hall's fire, the star, the ladder's winding, how lit the nest is
  const seen: Array<keyof Pose> = ['solid', 'fire', 'far', 'spiral', 'front'];
  for (const len of [32, 144, 600]) {
    for (const ch of ['intro', 'groove', 'breakdown', 'peak', 'outro'] as Chapter[]) {
      const at = [0.1, 0.5, 0.9].map((p) => poseOf(told(ch, p * len, len, 1)));
      for (const [i, j] of [[0, 1], [1, 2]]) {
        const moved = seen.reduce((sum, k) => sum + Math.abs(at[i][k] - at[j][k]), 0);
        assert.ok(moved > 0.35 || (ch === 'outro' && i === 1), ch + ' of ' + len + ' beats: from ' + [0.1, 0.5, 0.9][i] + ' to ' + [0.1, 0.5, 0.9][j] + ' it moves only ' + moved.toFixed(2));
      }
    }
  }
});

test('Zoom Through: on a very fine screen the haze takes fewer samples, never none', function () {
  const size = U.uRes.value.clone();
  for (const [h, lo, hi] of [[720, 1, 1], [1080, 1, 1], [1440, 0.7, 0.8], [2160, 0.5, 0.5], [4320, 0.5, 0.5]]) {
    U.uRes.value.set(h * 16 / 9, h);
    const w = snap(new Player().play('groove', 1, 16).s).uBody[3];
    assert.ok(w >= lo - 1e-9 && w <= hi + 1e-9, h + ' lines: ' + w);
  }
  U.uRes.value.copy(size);
});

test('Zoom Through: the turn is never dark: the ladder is lit before we look up at it, and until we have looked away', function () {
  for (const [from, to] of [['groove', 'breakdown'], ['peak', 'breakdown'], ['breakdown', 'build'], ['breakdown', 'outro'], ['breakdown', 'groove']] as Array<[Chapter, Chapter]>) {
    const g = new Glide();
    g.step(told(from, 30, 64, 1), 0, false, true);
    for (let i = 0; i <= 400; i++) {
      const o = g.step(told(to, i / 25, 64, 1), i ? 1 / 25 : 0, i === 0, false);
      // a third of the way round the nest has left the frame and the ladder is what there is to see
      if (o.turn > 0.33) assert.ok(o.ladder > 0.6, from + ' to ' + to + ', ' + (i / 25).toFixed(2) + ' beats in: turned ' + o.turn.toFixed(2) + ', the ladder at ' + o.ladder.toFixed(2));
    }
  }
});

test('Zoom Through: the ladder\'s columns of light fade out towards the level we are on, they do not end in an edge', function () {
  const src = infiniteZoom().material.fragmentShader;
  const weight = /float upLight = uLad\.x \* smoothstep\(0\.0, 0\.5, rd\.z\);/, from = src.indexOf('float hw = 0.25 * LS;'), to = src.indexOf('// the star it hangs from');
  assert.ok(weight.test(src) && from > 0 && to > from);
  const columns = src.slice(from, to);
  assert.ok(/col \+=[^;]*\* upLight;/.test(columns), 'the columns are drawn by the weight that is nothing on the level');
});

/** How bright the drop's ring of light is drawn, by the shader's own line (its falloff across the ring left out); 0 when its block is not drawn. */
function ringLight(u: Record<string, number[]>, src: string): number {
  const m = /exp\(-sq\(\(rl - rr\) \/ \([^;]*?\)\)\) \* ([^;]+?) \* \(1\.0 - 0\.8 \* giant\)/.exec(src);
  const gate = /if \(uCore\.w < ([\d.]+)\) \{\s+vec3 hv/.exec(src);
  assert.ok(m && gate, 'the ring\'s line was found');
  if (!(u.uCore[3] < parseFloat(gate[1]))) return 0;
  const f = new Function('b', 'bb', 'uRing', 'exp', 'smoothstep', 'return ' + m[1] + ';');
  return f(u.uCore[3], u.uRing[0], { x: u.uRing[0], y: u.uRing[1] }, Math.exp, function (a: number, b: number, x: number) { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); });
}

test('Zoom Through: a ring of the drop only dies away, it is never cut: also when the drop is reported between two beats, looped, or left early', function () {
  const src = infiniteZoom().material.fragmentShader;
  const run = function (what: string, late: number, go: (pl: Player, see: (u: Record<string, number[]>, inn: number) => void) => void): number {
    const pl = new Player();
    pl.play('breakdown', 32, 32);
    pl.c.beatPos = Math.round(pl.c.beatPos) + late;
    let last = 0, rings = 0, up = false;
    go(pl, function (u, inn) {
      const l = ringLight(u, src);
      assert.ok(last - l < 0.04, what + ', reported ' + late + ' of a beat off: ' + inn.toFixed(2) + ' beats in the ring goes from ' + last.toFixed(3) + ' to ' + l.toFixed(3) + ' in one frame');
      if (l > last + 1e-6 && !up) rings++;
      up = l > last + 1e-6;
      last = l;
    });
    return rings;
  };
  for (const late of [0, 0.2, 0.4, 0.49, -0.3, -0.49]) {
    assert.equal(run('a whole drop', late, (pl, see) => pl.play('drop', 16, 16, see).play('peak', 20, 64, see)), 4, 'one ring for each bar of the drop, ' + late);
    for (const at of [1.3, 4.3, 5.1, 8.2]) for (const to of ['breakdown', 'groove', 'outro'] as Chapter[]) {
      run('left for the ' + to + ' at beat ' + at, late, (pl, see) => pl.play('drop', at, 16, see).play(to, 12, 64, see));
    }
  }
  // a DJ's loops inside the drop: over a bar line, and of the line itself
  for (const [from, len] of [[3, 2], [3.75, 0.5], [7.5, 1], [2, 4]]) {
    const rings = run('a loop of ' + len + ' from ' + from, 0, (pl, see) => { pl.play('drop', from, 16, see); for (let i = 0; i < 16 / len; i++) pl.play('drop', len, 16, see, from); });
    assert.ok(rings <= 7, rings + ' rings in 16 beats');
  }
});

test('Zoom Through: a drop whose first frame comes late still has its own hall at once', function () {
  for (const inn of [0, 0.02, 0.3, 0.9]) {
    for (const nth of [1, 2, 3]) {
      const pl = new Player();
      pl.play('drop', 16, 16).play('peak', 20, 64).play('build', 8, 8);
      pl.drops = nth - 1;
      let first = true;
      pl.play('drop', 0.5, 16, function (u) { if (first) assert.equal(u.uForm[0], (nth - 1) % 3, 'drop ' + nth + ', first seen ' + inn + ' beats in'); first = false; }, inn);
    }
  }
});

test('Zoom Through: into the groove from anywhere, at any moment of the beat and at full power, the fall never runs backwards', function () {
  LOUD.groove = 1;
  let worst = 0, at = '';
  for (const bpm of [120, 138, 174]) {
    for (let i = 0; i < 48; i++) {
      const pl = new Player(bpm);
      pl.play('build', 4 + i * 0.13, 32); // (where the fall stands and where the beat is, all the ways they can meet)
      let last = snap(pl.s).uZoom[0];
      pl.play('groove', 20, 64, function (u, inn) {
        const d = zoomStep(last, u.uZoom[0]);
        if (d < worst) { worst = d; at = bpm + ' BPM, way in ' + i + ', ' + inn.toFixed(2) + ' beats in'; }
        last = u.uZoom[0];
      });
      // and a jump of the clock in the groove itself
      pl.c.beatPos += 0.6 + 0.31 * i;
      pl.play('groove', 20, 64, function (u, inn) {
        const d = zoomStep(last, u.uZoom[0]);
        if (d < worst) { worst = d; at = bpm + ' BPM, a jump of ' + (0.6 + 0.31 * i).toFixed(2) + ' beats, ' + inn.toFixed(2) + ' beats after'; }
        last = u.uZoom[0];
      }, 20);
    }
  }
  assert.ok(worst > -1e-9, 'it runs back by ' + (-worst).toExponential(2) + ' of a logo in a frame (' + at + ')');
});

// ---- The telescope beside the ladder (zoom-through-webb.ts) ----

/** Where the telescope's middle stands on the screen now, in screen heights from its middle, and how large ten metres of it are. */
function webbOnScreen(s: ShaderScene, u: Record<string, number[]>): { x: number; y: number; size: number } {
  const w = (s as unknown as { webb: Webb }).webb, m = (w.scene.children[0] as THREE.Mesh).matrix.elements;
  const d = [m[12] - u.uRo[0], m[13] - u.uRo[1], m[14] - u.uRo[2]], c = u.uCamM; // columns: right, up, ahead
  const at = [0, 1, 2].map(function (k) { return c[3 * k] * d[0] + c[3 * k + 1] * d[1] + c[3 * k + 2] * d[2]; });
  return { x: at[0] / at[2] * u.uFoc[0], y: at[1] / at[2] * u.uFoc[0], size: Math.hypot(m[0], m[1], m[2]) / at[2] * u.uFoc[0] };
}
test('Zoom Through: the telescope hangs beside the ladder in every breakdown, whole or nearly so for most of it, on the other side the next time', function () {
  const sides: number[] = [];
  for (const [drops, len] of [[0, 128], [1, 32], [2, 64]]) for (const variant of [0, 1, 2, 3]) {
    const p = new Player(); p.drops = drops; p.variant = variant;
    let seen = 0, n = 0, side = 0;
    p.play('build', 8, 32).play('breakdown', len, len, function (u, inn) {
      if (inn < 12) return;
      const w = webbOnScreen(p.s, u); n++;
      assert.equal(u.uWebbAt[1], 1);
      if (Math.abs(w.x) > 0.2 && Math.abs(w.x) < 0.85 && Math.abs(w.y) < 0.5) seen++;
      side = Math.sign(w.x);
    });
    sides.push(side);
    assert.ok(seen / n > 0.6, 'after ' + drops + ' drops, look ' + variant + ': beside the ladder in ' + (100 * seen / n).toFixed(0) + '% of its frames');
  }
  assert.ok(sides[0] === -sides[4] && sides[4] === -sides[8], 'the sides: ' + sides);
});
test('Zoom Through: the telescope never jumps, also when a deck cues inside the breakdown, and is not there in any other chapter', function () {
  for (const other of [false, true]) for (const [a, b] of [[0, 100], [100, 20], [60, 64], [104, 0]]) {
    const p = new Player();
    let was: { x: number; y: number; size: number } | null = null, most = 0;
    const each = function (u: Record<string, number[]>): void { const w = webbOnScreen(p.s, u); if (was && u.uLad[0] > 0.01) most = Math.max(most, Math.hypot(w.x - was.x, w.y - was.y), Math.abs(w.size - was.size)); was = w; };
    p.play('breakdown', 24, 128, each, a);
    if (other) p.drops++; // (the cue goes into another breakdown: the same chapter's name, another place in the story)
    p.play('breakdown', 24, other ? 32 : 128, each, b);
    assert.ok(most < 0.042, 'from beat ' + a + ' to beat ' + b + (other ? ' of another breakdown' : '') + ' it jumps by ' + most.toFixed(3) + ' of the screen');
  }
  for (const c of CHAPTERS) if (c !== 'breakdown') {
    const p = new Player(); p.play('breakdown', 24, 64); let last = 1;
    p.play(c, 16, 64, function (u) { last = u.uWebbAt[1]; });
    assert.equal(last, 0, 'still there 16 beats into the ' + c);
  }
  assert.ok([0, 0.5, 1].every(function (k) { return Object.values(webbAt(k, 9, 1, 0)).every(Number.isFinite); }));
});
test('Zoom Through: whatever stands in the picture says how far off it is where it covers it: the dust before it is drawn over it, the dust behind it is not', function () {
  const src = infiniteZoom().material.fragmentShader, main = src.slice(src.indexOf('float tSum = 0.0;'), src.indexOf('float tEnd = tSum'));
  const covers = main.split('T *= 1.0 - ').slice(0, -1).map(function (before) { return before.slice(before.lastIndexOf('col += T *')); });
  assert.ok(covers.length >= 4, 'the rungs, the nest, the telescope before a rung and behind them all: ' + covers.length);
  for (const c of covers) assert.ok(/tSum \+= T \*/.test(c), 'it covers the picture and has no distance: ' + c.trim());
});
test('Zoom Through: the page\'s warm-up compiles and checks the telescope too', function () {
  const s = infiniteZoom() as unknown as { webb: Webb; passScenes(): THREE.Object3D[] };
  assert.deepEqual(s.passScenes(), [s.webb.scene]);
});
