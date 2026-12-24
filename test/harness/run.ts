// Drives the page's own AudioEngine and Director from a signal, with no
// browser: the engine builds its graph on fake nodes, the harness filters
// the signal through that graph, hands the engine's own audio callback
// 1024-sample buffers as they complete, and calls update() at 60 frames a
// second. What the engine and the director decide is recorded per frame.

import { AudioEngine, AudioFrame } from '../../src/visualizer/audio';
import { Director } from '../../src/visualizer/director';
import { Scene } from '../../src/visualizer/scene';
import { FakeContext, FakeNode, Graph } from './fake-audio';
import { callOff } from './rows';
import { hopPhase } from './phase';

/** Anything that can fill consecutive chunks of a mono signal. */
export interface Source {
  readonly length: number;
  render(out: Float32Array, s0: number): void;
}

/**
 * How the director (PR 54's) changed the show, for the record: cut, a drop's change; melt, a breakdown's;
 * back, to a show it had replaced (as after a lone hit); glide, any other. The table judges the detector's
 * own events; the director's rules are its own suites' (test/round2.test.ts, test/director-time.test.ts).
 */
export interface SceneChange { t: number; kind: string; how: 'cut' | 'glide' | 'melt' | 'back'; name: string; from: string }

export interface Run {
  seconds: number;
  fps: number;
  /** The hop phase's pad (s) before the signal in the stream (PAD8); every recorded time is signal time. */
  off?: number;
  filters: string[];
  times: Float64Array;
  beatPos: Float64Array;
  bpm: Float32Array;
  locked: Uint8Array;
  breakdown: Uint8Array;
  /** The kind of scene the director plays, per frame (1 = peak). */
  peakScene: Uint8Array;
  drops: number[];
  kicks: number[];   // frames with onKick
  /** Every kick the engine heard (its lastKick, on the sample clock): what the breakdown and the return go by. */
  heard: number[];
  /** Frames that said onBreakdown, and frames that said onFalseReturn (a return called off). */
  breakdownEvents: number[];
  falseReturns: number[];
  /** AudioFrame.build per frame. */
  build: Float32Array;
  /** Frames whose build contradicts itself: outside 0 to 1, outside a breakdown, falling while it goes on, or onBuild anywhere but at its start. */
  buildFaults: number[];
  /** Frames that contradict themselves: onBreakdown with breakdown false, or two of onDrop, onBreakdown, onFalseReturn. */
  faults: number[];
  scenes: SceneChange[];
  /** Hop energies (bass, mid, high) as the engine's callback measured them. */
  hops?: Float32Array;
}

function fakeScene(name: string, kind: 'peak' | 'break'): Scene {
  return {
    name: name, kind: kind, bloom: 1,
    scene: null as unknown as Scene['scene'], camera: null as unknown as Scene['camera'],
    enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ },
  };
}

export interface RunOpts {
  sampleRate?: number;
  fps?: number;
  keepHops?: boolean;
  /** The input stalls in these spans (s): its samples never reach the engine's callback, as a dead input. */
  stalls?: [number, number][];
  /**
   * The page draws no frame in these spans (s): a hidden tab or a long hitch. The audio callback goes on, so
   * hops queue up; the frame after the span runs with the page's dt, clamped at 0.5 s as main.ts does. The
   * run's per-frame records hold the last drawn frame meanwhile, and the probe is not called.
   */
  renderStalls?: [number, number][];
  /** Called after every frame with the engine, the director and the frame (tests that read the engine's state). */
  probe?: (t: number, engine: AudioEngine, director: Director, f: AudioFrame) => void;
}

export function run(src: Source, opts: RunOpts = {}): Run {
  const sr = opts.sampleRate || 48000;
  const fps = opts.fps || 60;
  // The engine reads the page's clock (performance.now) where no time is
  // given to it, as when hops arrive: keep that clock on the signal's time.
  let now = 0;
  const realNow = Object.getOwnPropertyDescriptor(performance, 'now');
  Object.defineProperty(performance, 'now', { value: function () { return now * 1000; }, configurable: true, writable: true });
  try { return drive(src, sr, fps, opts, function (t: number) { now = t; }); } finally {
    if (realNow) Object.defineProperty(performance, 'now', realNow); else delete (performance as { now?: unknown }).now;
  }
}

function drive(src: Source, sr: number, fps: number, opts: RunOpts, setNow: (t: number) => void): Run {
  const ctx = new FakeContext(sr);
  const input = new FakeNode('source');
  const engine = new AudioEngine();
  engine.useSource(ctx as unknown as AudioContext, input as unknown as AudioNode);
  const proc = ctx.processors[ctx.processors.length - 1];
  if (!proc || !proc.onaudioprocess) throw new Error('harness: the engine set up no audio callback');
  const size = proc.bufferSize;
  // The hop phase (PAD8=k, 0 to 7: scripts/detector-phases.mjs): the stream the engine hears starts with k/8
  // of its hop of zeros, so the hops fall elsewhere against the signal, as they do from one page start to the
  // next. The page's timing stays as at 0 on the stream's own clock (frames at (i+1)/fps, the first frame
  // before the first buffer); every time recorded is given back on the signal's own time. Unset: 0, the
  // numbers as they always were
  const pad = Math.round(hopPhase() * (size / 2) / 8);
  // A probe reads the engine's own fields, which run on the stream's clock: it would get signal time here
  if (pad && opts.probe) throw new Error('harness: a probe reads the engine on the stream\'s clock; run probe tests at PAD8=0, not ' + process.env.PAD8);
  const off = pad / sr;
  const feed: Source = pad ? { length: src.length + pad, render: function (out: Float32Array, s0: number): void {
    if (s0 >= pad) { src.render(out, s0 - pad); return; }
    out.fill(0, 0, pad - s0);
    const tmp = new Float32Array(out.length - (pad - s0));
    src.render(tmp, 0);
    out.set(tmp, pad - s0);
  } } : src;
  const graph = new Graph(input, sr, size);

  const scenes = [fakeScene('p1', 'peak'), fakeScene('p2', 'peak'), fakeScene('p3', 'peak'),
    fakeScene('b1', 'break'), fakeScene('b2', 'break'), fakeScene('b3', 'break')];
  const director = new Director(scenes, 0, 1); // seeded: the same hand-overs on every run

  const seconds = src.length / sr;
  const nFrames = Math.floor(feed.length / sr * fps);
  const r: Run = {
    seconds: seconds, fps: fps, off: off, filters: graph.filters,
    times: new Float64Array(nFrames), beatPos: new Float64Array(nFrames), bpm: new Float32Array(nFrames),
    locked: new Uint8Array(nFrames), breakdown: new Uint8Array(nFrames), peakScene: new Uint8Array(nFrames), build: new Float32Array(nFrames), buildFaults: [],
    drops: [], kicks: [], heard: [], breakdownEvents: [], falseReturns: [], faults: [], scenes: [],
  };
  // The engine's own record of its last kick (a private field, read here only to count what it heard)
  const eng = engine as unknown as { lastKick: number };
  let lastKick = eng.lastKick;
  const hopList: number[] = [];
  const x = new Float32Array(size);
  const event = {
    inputBuffer: {
      length: size, numberOfChannels: graph.channels.length,
      getChannelData: function (i: number): Float32Array { return graph.channels[i]; },
    },
  };
  let delivered = 0; // samples handed to the callback
  let drawn = 0;     // when the last frame was drawn
  let skipped = false;
  let was = 0; // the last drawn frame's build
  let cur = director.cur;
  const seen = new Set([cur]);
  for (let i = 0; i < nFrames; i++) {
    const t = (i + 1) / fps;
    while (delivered + size <= feed.length && (delivered + size) / sr <= t) {
      setNow((delivered + size) / sr);
      feed.render(x, delivered);
      graph.process(x);
      if (opts.keepHops) {
        const hop = size / 2; // the engine's hop: half its callback buffer, at every rate
        for (let o = 0; o + hop <= size; o += hop) {
          for (const c of graph.channels) {
            let e = 0;
            for (let k = o; k < o + hop; k++) e += c[k] * c[k];
            hopList.push(e / hop);
          }
        }
      }
      const at = delivered / sr - off;
      const stalled = (opts.stalls || []).some(function (w) { return at >= w[0] && at < w[1]; });
      if (!stalled) (proc.onaudioprocess as (e: unknown) => void)(event);
      delivered += size;
    }
    setNow(t);
    if ((opts.renderStalls || []).some(function (w) { return t - off >= w[0] && t - off < w[1]; })) {
      if (i > 0) {
        r.times[i] = t - off; r.beatPos[i] = r.beatPos[i - 1]; r.bpm[i] = r.bpm[i - 1]; r.locked[i] = r.locked[i - 1];
        r.breakdown[i] = r.breakdown[i - 1]; r.peakScene[i] = r.peakScene[i - 1]; r.build[i] = r.build[i - 1];
      }
      skipped = true;
      continue;
    }
    const f: AudioFrame = engine.update(t, skipped ? Math.min(0.5, t - drawn) : 1 / fps);
    drawn = t;
    skipped = false;
    director.update(f);
    r.times[i] = t - off;
    r.beatPos[i] = f.beatPos;
    r.bpm[i] = f.bpm;
    r.locked[i] = f.locked ? 1 : 0;
    r.breakdown[i] = f.breakdown ? 1 : 0;
    r.build[i] = f.build || 0;
    // A detector from before the build (the sweep's base) says nothing of one: no fault
    if (f.build !== undefined && (!(f.build >= 0 && f.build <= 1) || (f.build > 0 && !f.breakdown) || (f.build > 0 && f.build < was) || f.onBuild !== (f.build > 0 && was === 0))) r.buildFaults.push(t - off);
    was = f.build || 0;
    if (f.onDrop) r.drops.push(t - off);
    if (f.onKick) r.kicks.push(t - off);
    const fr = f as AudioFrame & { onFalseReturn?: boolean };
    if (f.onBreakdown) r.breakdownEvents.push(t - off);
    if (fr.onFalseReturn) r.falseReturns.push(t - off);
    if ((f.onBreakdown && !f.breakdown) || (f.onDrop ? 1 : 0) + (f.onBreakdown ? 1 : 0) + (fr.onFalseReturn ? 1 : 0) > 1) r.faults.push(t - off);
    if (eng.lastKick !== lastKick) { lastKick = eng.lastKick; r.heard.push(lastKick - off); }
    r.peakScene[i] = director.cur.scene.kind === 'peak' ? 1 : 0;
    if (director.cur !== cur) {
      const from = cur.scene.name;
      cur = director.cur;
      const moment = director.change ? director.change.plan.moment : null;
      const how = seen.has(cur) ? 'back' : moment === 'drop' ? 'cut' : moment === 'break' ? 'melt' : 'glide';
      seen.add(cur);
      r.scenes.push({ t: t - off, kind: cur.scene.kind, how: how, name: cur.scene.name, from: from });
    }
    if (opts.probe) opts.probe(t - off, engine, director, f);
  }
  if (opts.keepHops) r.hops = new Float32Array(hopList);
  return r;
}

// ---- What a run says, in the table's terms ----

export function intervals(r: Run): [number, number][] {
  const out: [number, number][] = [];
  let open = -1;
  for (let i = 0; i < r.times.length; i++) {
    const b = r.breakdown[i] === 1;
    if (b && open < 0) open = i === 0 ? 0 : r.times[i];
    if (!b && open >= 0) { out.push([open, r.times[i]]); open = -1; }
  }
  if (open >= 0) out.push([open, Infinity]);
  return out;
}

/** The builds of a run: when each began and ended (Infinity: still on at the end), and how high it rose. */
export function buildsOf(r: Run): { from: number; to: number; top: number }[] {
  const out: { from: number; to: number; top: number }[] = [];
  let on = false;
  for (let i = 0; i < r.times.length; i++) {
    const b = r.build[i];
    if (b > 0 && !on) out.push({ from: r.times[i], to: Infinity, top: b });
    else if (b > 0) out[out.length - 1].top = b;
    else if (on) out[out.length - 1].to = r.times[i];
    on = b > 0;
  }
  return out;
}

/** The beat clock's position at time t, interpolated between frames. */
function beatAt(r: Run, t: number): { pos: number; bpm: number; locked: boolean; i: number } | null {
  const i = Math.floor((t + (r.off || 0)) * r.fps) - 1; // the last frame at or before t
  if (i < 0 || i + 1 >= r.times.length) return null;
  const t0 = r.times[i], t1 = r.times[i + 1];
  const k = (t - t0) / (t1 - t0);
  const p0 = r.beatPos[i], p1 = r.beatPos[i + 1];
  if (Math.abs(p1 - p0) > 0.5) return null; // a drop re-anchored the clock here
  return { pos: p0 + (p1 - p0) * k, bpm: r.bpm[i], locked: r.locked[i] === 1 && r.locked[i + 1] === 1, i: i };
}

/**
 * Where the picture's beat lands against each real kick, in ms (positive:
 * the picture is late), over kicks heard while the clock says it is locked.
 */
export function phaseErrors(r: Run, kickTimes: number[], from = 0, to = Infinity): number[] {
  const out: number[] = [];
  for (const tk of kickTimes) {
    if (tk < from || tk > to) continue;
    const b = beatAt(r, tk);
    if (!b || !b.locked) continue;
    const e = b.pos - Math.round(b.pos); // beats the clock is past its nearest beat
    out.push(-e * 60000 / b.bpm);
  }
  return out;
}

export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = xs.slice().sort(function (a, b) { return a - b; });
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function bpmAt(r: Run, t: number): number {
  const i = Math.min(r.times.length - 1, Math.max(0, Math.floor((t + (r.off || 0)) * r.fps) - 1));
  return r.bpm[i];
}

/**
 * The drops of a run, each with when it was called off (-1: it stood). A flash is called off when the
 * detector takes it back (onFalseReturn) within callOff(bpm) s of it (two bars and the time to see it).
 * A drop followed by a new breakdown stood. With no bpm, each drop's own tempo reading counts (a recording).
 */
export function drops(r: Run, bpm?: number): { t: number; off: number }[] {
  return r.drops.map(function (t) {
    const within = callOff(bpm || bpmAt(r, t));
    const back = r.falseReturns.filter(function (x) { return x > t && x - t < within; })[0];
    return { t: t, off: back === undefined ? -1 : back };
  });
}
