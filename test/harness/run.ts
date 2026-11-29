// Drives the page's own AudioEngine and Director from a signal, with no
// browser: the engine builds its graph on fake nodes, the harness filters
// the signal through that graph, hands the engine's own audio callback
// 1024-sample buffers as they complete, and calls update() at 60 frames a
// second. What the engine and the director decide is recorded per frame.

import { AudioEngine, AudioFrame } from '../../src/visualizer/audio';
import { Director } from '../../src/visualizer/director';
import { Scene } from '../../src/visualizer/scene';
import { FakeContext, FakeNode, Graph } from './fake-audio';

/** Anything that can fill consecutive chunks of a mono signal. */
export interface Source {
  readonly length: number;
  render(out: Float32Array, s0: number): void;
}

/** cut: hard cut (a drop); glide: back to a peak; melt: into a breakdown; back: to the break scene a lone hit interrupted. */
export interface SceneChange { t: number; kind: string; how: 'cut' | 'glide' | 'melt' | 'back'; name: string; from: string }

export interface Run {
  seconds: number;
  fps: number;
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
  const graph = new Graph(input, sr, size);

  const scenes = [fakeScene('p1', 'peak'), fakeScene('p2', 'peak'), fakeScene('p3', 'peak'),
    fakeScene('b1', 'break'), fakeScene('b2', 'break'), fakeScene('b3', 'break')];
  const director = new Director(scenes, 0);

  const seconds = src.length / sr;
  const nFrames = Math.floor(seconds * fps);
  const r: Run = {
    seconds: seconds, fps: fps, filters: graph.filters,
    times: new Float64Array(nFrames), beatPos: new Float64Array(nFrames), bpm: new Float32Array(nFrames),
    locked: new Uint8Array(nFrames), breakdown: new Uint8Array(nFrames), peakScene: new Uint8Array(nFrames),
    drops: [], kicks: [], heard: [], scenes: [],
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
  let cur = director.cur;
  for (let i = 0; i < nFrames; i++) {
    const t = (i + 1) / fps;
    while (delivered + size <= src.length && (delivered + size) / sr <= t) {
      setNow((delivered + size) / sr);
      src.render(x, delivered);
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
      (proc.onaudioprocess as (e: unknown) => void)(event);
      delivered += size;
    }
    setNow(t);
    const f: AudioFrame = engine.update(t, 1 / fps);
    director.update(f);
    r.times[i] = t;
    r.beatPos[i] = f.beatPos;
    r.bpm[i] = f.bpm;
    r.locked[i] = f.locked ? 1 : 0;
    r.breakdown[i] = f.breakdown ? 1 : 0;
    if (f.onDrop) r.drops.push(t);
    if (f.onKick) r.kicks.push(t);
    if (eng.lastKick !== lastKick) { lastKick = eng.lastKick; r.heard.push(lastKick); }
    r.peakScene[i] = director.cur.scene.kind === 'peak' ? 1 : 0;
    if (director.cur !== cur) {
      const from = cur.scene.name;
      cur = director.cur;
      const lone = (f as AudioFrame & { onFalseReturn?: boolean }).onFalseReturn;
      const how = director.prev === null ? 'cut' : lone ? 'back' : cur.scene.kind === 'break' ? 'melt' : 'glide';
      r.scenes.push({ t: t, kind: cur.scene.kind, how: how, name: cur.scene.name, from: from });
    }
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

/** The beat clock's position at time t, interpolated between frames. */
function beatAt(r: Run, t: number): { pos: number; bpm: number; locked: boolean; i: number } | null {
  const i = Math.floor(t * r.fps) - 1; // the last frame at or before t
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
  const i = Math.min(r.times.length - 1, Math.max(0, Math.floor(t * r.fps) - 1));
  return r.bpm[i];
}
