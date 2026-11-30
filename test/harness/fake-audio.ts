// Small fakes for the Web Audio objects AudioEngine touches. The engine
// builds its graph on them as it would in the browser; the harness then
// reads that graph back (which filters, at which settings, into which
// channel of the analysis callback) and runs signals through it with the
// spec's biquad formulas. So the page's own filter settings are the ones
// tested, and the engine's own callback receives the samples.

import { Biquad } from './biquad';

export class FakeParam { value = 0; }

export class FakeNode {
  outs: { node: FakeNode; input: number }[] = [];
  type = '';
  frequency = new FakeParam();
  Q = new FakeParam();
  gain = new FakeParam();
  onaudioprocess: ((e: unknown) => void) | null = null;
  constructor(public kind: string, public bufferSize = 0) {}
  connect(dest: FakeNode, _output = 0, input = 0): FakeNode {
    this.outs.push({ node: dest, input: input });
    return dest;
  }
  disconnect(): void { this.outs = []; }
}

export class FakeContext {
  state = 'running';
  destination = new FakeNode('destination');
  processors: FakeNode[] = [];
  constructor(public sampleRate: number) {}
  createBiquadFilter(): FakeNode { return new FakeNode('biquad'); }
  createChannelMerger(): FakeNode { return new FakeNode('merger'); }
  createGain(): FakeNode { return new FakeNode('gain'); }
  createScriptProcessor(size: number): FakeNode {
    const p = new FakeNode('processor', size);
    this.processors.push(p);
    return p;
  }
  resume(): Promise<void> { return Promise.resolve(); }
}

/**
 * The analysis graph the engine connected below `src`, evaluated chunk by
 * chunk: every biquad keeps its state, the merger's inputs become the
 * channels the processor sees.
 */
export class Graph {
  readonly channels: Float32Array[];
  readonly filters: string[] = [];
  private paths: { chain: Biquad[]; channel: number }[] = [];
  private tmp: Float32Array;

  constructor(src: FakeNode, sampleRate: number, readonly chunk: number) {
    const walk = (node: FakeNode, chain: { type: string; f: number; q: number }[]): void => {
      for (const o of node.outs) {
        const n = o.node;
        if (n.kind === 'biquad') {
          walk(n, chain.concat([{ type: n.type, f: n.frequency.value, q: n.Q.value }]));
        } else if (n.kind === 'merger') {
          this.paths.push({
            chain: chain.map(function (c) { return new Biquad(c.type, c.f, c.q, sampleRate); }),
            channel: o.input,
          });
          this.filters[o.input] = chain.map(function (c) { return c.type + ' ' + c.f + ' Hz Q ' + c.q; }).join(' -> ');
        }
      }
    };
    walk(src, []);
    if (!this.paths.length) throw new Error('harness: the engine connected no filters to a merger');
    const nch = Math.max.apply(null, this.paths.map(function (p) { return p.channel; })) + 1;
    this.channels = [];
    for (let i = 0; i < nch; i++) this.channels.push(new Float32Array(chunk));
    this.tmp = new Float32Array(chunk);
  }

  /** Filter one chunk of the input into the channels. */
  process(x: Float32Array): void {
    for (const c of this.channels) c.fill(0);
    for (const p of this.paths) {
      this.tmp.set(x);
      for (const f of p.chain) f.run(this.tmp, this.tmp);
      const ch = this.channels[p.channel];
      for (let i = 0; i < ch.length; i++) ch[i] += this.tmp[i];
    }
  }
}
