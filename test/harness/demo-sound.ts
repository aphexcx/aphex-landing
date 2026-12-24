// What ?demo's drum machine (src/visualizer/demo.ts) sounds like, rendered without a browser: the page's own DemoSource
// schedules its sounds on a context that writes them down, and each is computed as the Web Audio spec says, so a test
// can put the demo through the engine as any recording (run.ts).

import { DemoSource } from '../../src/visualizer/demo';
import { Biquad } from './biquad';
import { Source } from './run';
import { rng } from './synth';

interface Event { t: number; v: number; ramp: boolean }
class Param {
  value: number;
  private events: Event[] = [];
  constructor(v: number) { this.value = v; }
  setValueAtTime(v: number, t: number): void { this.events.push({ t: t, v: v, ramp: false }); }
  exponentialRampToValueAtTime(v: number, t: number): void { this.events.push({ t: t, v: v, ramp: true }); }
  at(t: number): number {
    let v = this.value, from = 0;
    for (const e of this.events) {
      if (e.t <= t) { v = e.v; from = e.t; continue; }
      return e.ramp ? v * Math.pow(e.v / v, (t - from) / (e.t - from)) : v;
    }
    return v;
  }
}
/** A node of any kind: what it does is told by its kind when it is rendered. */
class Node {
  to: Node | null = null;
  type = 'sine';
  frequency = new Param(440);
  gain = new Param(1);
  buffer: { data: Float32Array } | null = null;
  loop = false;
  from = 0; until = Infinity; offset = 0;
  constructor(readonly kind: string, private started: Node[]) {}
  connect(n: Node): Node { this.to = n; return n; }
  start(t: number, offset = 0): void { this.from = t; this.offset = offset; this.started.push(this); }
  stop(t: number): void { this.until = t; }
}

/** `seconds` of the demo at `rate`; the same every time. */
export function demoSound(rate: number, seconds: number): Source {
  const started: Node[] = [], rand = rng(9), out = new Float32Array(Math.ceil(seconds * rate));
  const make = function (kind: string) { return function (): Node { return new Node(kind, started); }; };
  const ctx = {
    sampleRate: rate, currentTime: 0, state: 'running', destination: new Node('out', started),
    createGain: make('gain'), createOscillator: make('osc'), createBufferSource: make('noise'), createBiquadFilter: make('filter'),
    createBuffer: function (_c: number, n: number) { const data = new Float32Array(n); return { data: data, getChannelData: function () { return data; } }; },
    resume: function () { return Promise.resolve(); },
  };
  const g = globalThis as unknown as Record<string, unknown>, was = { window: g.window, setInterval: g.setInterval, random: Math.random };
  let tick = function (): void { /* until the demo gives its timer */ };
  g.window = { AudioContext: function () { return ctx; } };
  g.setInterval = function (f: () => void) { tick = f; return 0; };
  Math.random = rand;
  let demo: DemoSource;
  try {
    demo = new DemoSource();
    for (; ctx.currentTime < seconds; ctx.currentTime += 0.05) tick();
  } finally { g.window = was.window; g.setInterval = was.setInterval; Math.random = was.random; }

  const end = demo.output as unknown as Node;
  for (const s of started) {
    const a = Math.round(s.from * rate), b = Math.min(out.length, Math.round(s.until * rate));
    if (b <= a) continue;
    const x = new Float32Array(b - a);
    let ph = 0;
    for (let i = 0; i < x.length; i++) {
      if (s.kind === 'noise') { const k = Math.floor(s.offset * rate) + i, d = s.buffer!.data; x[i] = s.loop || k < d.length ? d[k % d.length] : 0; continue; }
      x[i] = s.type === 'sawtooth' ? 2 * ((ph + 0.5) % 1) - 1 : s.type === 'triangle' ? 1 - 4 * Math.abs((ph + 0.25) % 1 - 0.5) : Math.sin(2 * Math.PI * ph);
      ph += s.frequency.at(s.from + i / rate) / rate;
    }
    for (let n = s.to; n; n = n.to) {
      if (n.kind === 'filter') {
        // A bandpass (the snare's) as its two sides
        if (n.type === 'bandpass') { new Biquad('highpass', n.frequency.value, 0, rate).run(x, x); new Biquad('lowpass', n.frequency.value, 0, rate).run(x, x); }
        else new Biquad(n.type, n.frequency.value, 1, rate).run(x, x);
      } else if (n.kind === 'gain') for (let i = 0; i < x.length; i++) x[i] *= n.gain.at(s.from + i / rate);
      if (n === end) break;
    }
    for (let i = 0; i < x.length; i++) out[a + i] += x[i];
  }
  return { length: out.length, render: function (o: Float32Array, at: number): void { for (let i = 0; i < o.length; i++) o[i] = at + i < out.length ? out[at + i] : 0; } };
}
