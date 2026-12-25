// Small fakes for the browser objects the visualizer's audio code touches:
// an AudioContext whose ScriptProcessors are fed by a test-chosen signal,
// getUserMedia, and one clock (world.t, in seconds) for everything.

export type Gen = (t: number) => [number, number, number]; // bass, mid, high energy (mean square) of the hop at t

export const world = {
  t: 0,
  gen: ((): [number, number, number] => [0, 0, 0]) as Gen,
  autoplay: true,     // contexts may run without a gesture
  gesture: false,     // a user gesture is being handled right now
  failBuild: false,   // the next context's createScriptProcessor throws
  gum: 'ok' as 'ok' | 'deny' | 'notfound' | 'hang',
  mic: 'Built-in',    // the name of the microphone getUserMedia gives
  gumCalls: [] as number[],
  contexts: [] as FakeContext[],
  streams: [] as FakeStream[],
  sources: 0,         // oscillators and buffer sources started (demo)
  asking: [] as Array<() => void>, // prompts left unanswered ('hang'): call one to answer Allow
  hidden: false,      // the tab is hidden: no frame runs (timers and audio callbacks still do)
  // What the page did since `mark`: 'resume' (of a suspended context), 'ask' (getUserMedia),
  // 'graph' (a new analysis graph on a context made before `mark`), 'graph*' (one on a context made after)
  mark: 0,
  log: [] as Array<{ t: number; what: string }>,
  closedByPage: 0,    // contexts the page code closed (the engine never should)
  lastFire: -1e9,     // when an audio callback last fired into a page handler
};

export function reset(): void {
  world.t = 0;
  world.gen = function () { return [0, 0, 0]; };
  world.autoplay = true;
  world.gesture = false;
  world.failBuild = false;
  world.gum = 'ok';
  world.mic = 'Built-in';
  world.gumCalls = [];
  world.contexts = [];
  world.streams = [];
  world.sources = 0;
  world.asking = [];
  world.hidden = false;
  world.mark = 0;
  world.log = [];
  world.closedByPage = 0;
  world.lastFire = -1e9;
}

/** Start a fresh step log from now. */
export function mark(): void { world.mark = world.t; world.log = []; }

class FakeParam {
  value = 0;
  setValueAtTime(): void { /* */ }
  exponentialRampToValueAtTime(): void { /* */ }
}

class FakeNode {
  connect<T>(n: T): T { return n; }
  disconnect(): void { /* */ }
}

class FakeProc extends FakeNode {
  onaudioprocess: ((e: unknown) => void) | null = null;
  dead = false; // its callbacks stopped
  fresh = true; // it has heard nothing yet
  constructor(public size: number, public stream: FakeStream | null) { super(); }
}

class FakeTrack {
  readyState: 'live' | 'ended' = 'live';
  label = world.mic; // Chrome: the same at every new request of the same microphone (its deviceId is just "default")
  private ls: Array<() => void> = [];
  addEventListener(_t: string, fn: () => void): void { this.ls.push(fn); }
  stop(): void { this.readyState = 'ended'; }
  /** The device went away: the browser ends the track and says so. */
  end(): void { this.readyState = 'ended'; this.ls.forEach(function (f) { f(); }); }
}

export class FakeStream {
  tracks = [new FakeTrack()];
  dead = false; // its device went quiet under it (delivers digital silence)
  getAudioTracks(): FakeTrack[] { return this.tracks; }
  getTracks(): FakeTrack[] { return this.tracks; }
  get stopped(): boolean { return this.tracks.every(function (t) { return t.readyState === 'ended'; }); }
}

export class FakeContext {
  state: 'suspended' | 'running' | 'closed';
  sampleRate = 48000;
  currentTime = 0;
  destination = new FakeNode();
  dead = false; // running, but no callback of it fires (its audio thread died)
  procs: FakeProc[] = [];
  private samples = Math.floor(world.t * 48000); // a context's clock starts when it is made
  private bufs = [new Float32Array(1024), new Float32Array(1024), new Float32Array(1024)];
  private zeros = [new Float32Array(1024), new Float32Array(1024), new Float32Array(1024)];
  private firsts = [new Float32Array(1024), new Float32Array(1024), new Float32Array(1024)]; // a microphone's first buffer
  private lastSource: FakeStream | null = null;
  bornAt = world.t;

  constructor() {
    this.state = world.autoplay || world.gesture ? 'running' : 'suspended';
    world.contexts.push(this);
  }
  resume(): Promise<void> {
    if (this.state === 'suspended') world.log.push({ t: world.t, what: 'resume' });
    if (this.state === 'suspended' && (world.autoplay || world.gesture)) this.state = 'running';
    return Promise.resolve();
  }
  suspend(): Promise<void> { if (this.state === 'running') this.state = 'suspended'; return Promise.resolve(); }
  close(): Promise<void> { if (this.state !== 'closed') world.closedByPage++; this.state = 'closed'; return Promise.resolve(); }
  /** The browser closes the context (or a fault does): not the page. */
  browserClose(): void { this.state = 'closed'; }
  createBiquadFilter(): unknown { return Object.assign(new FakeNode(), { type: '', frequency: new FakeParam(), Q: new FakeParam() }); }
  createChannelMerger(): unknown { return new FakeNode(); }
  createGain(): unknown { return Object.assign(new FakeNode(), { gain: new FakeParam() }); }
  createMediaStreamSource(s: FakeStream): unknown { this.lastSource = s; return new FakeNode(); }
  createScriptProcessor(size: number): unknown {
    if (world.failBuild) { world.failBuild = false; throw new Error('createScriptProcessor failed'); }
    // The page builds a graph from the source it just made: this processor hears that stream
    const p = new FakeProc(size, this.lastSource);
    this.procs.push(p);
    world.log.push({ t: world.t, what: this.bornAt < world.mark ? 'graph' : 'graph*' });
    return p;
  }
  createBuffer(_ch: number, len: number): unknown {
    const d = new Float32Array(len);
    return { getChannelData: function () { return d; } };
  }
  createOscillator(): unknown {
    return Object.assign(new FakeNode(), { type: '', frequency: new FakeParam(), start: function () { world.sources++; }, stop: function () { /* */ } });
  }
  createBufferSource(): unknown {
    return Object.assign(new FakeNode(), { buffer: null, start: function () { world.sources++; }, stop: function () { /* */ } });
  }

  /** Run this context's clock up to world.t, firing its processors' callbacks. */
  advance(): void {
    const target = Math.floor(world.t * this.sampleRate);
    if (this.state !== 'running') { this.samples = target; return; }
    const self = this;
    while (target - this.samples >= 1024) {
      const t0 = this.samples / this.sampleRate;
      this.samples += 1024;
      this.currentTime = this.samples / this.sampleRate;
      if (this.dead) continue;
      for (let h = 0; h < 1024; h += 512) {
        const e = world.gen(t0 + (h + 512) / this.sampleRate);
        for (let c = 0; c < 3; c++) this.bufs[c].fill(Math.sqrt(e[c]), h, h + 512);
      }
      for (let c = 0; c < 3; c++) this.firsts[c].fill(0.16 * this.bufs[c][512], 512); // Chrome: a new stream mostly begins with a silent hop and one 16 dB short
      const ev = { inputBuffer: { length: 1024, numberOfChannels: 3, getChannelData: function (c: number) { return self.bufs[c]; } } };
      const first = { inputBuffer: { length: 1024, numberOfChannels: 3, getChannelData: function (c: number) { return self.firsts[c]; } } };
      const quiet = { inputBuffer: { length: 1024, numberOfChannels: 3, getChannelData: function (c: number) { return self.zeros[c]; } } };
      this.procs.slice().forEach(function (p) {
        if (p.dead || !p.onaudioprocess) return;
        world.lastFire = world.t;
        p.onaudioprocess(p.stream && p.stream.dead ? quiet : p.stream && p.fresh ? first : ev);
        p.fresh = false;
      });
    }
  }
}

/** Install the fakes as the globals the page code reads. */
export function install(): void {
  const g = globalThis as unknown as Record<string, unknown>;
  const win = { AudioContext: FakeContext };
  Object.defineProperty(g, 'window', { value: win, configurable: true, writable: true });
  Object.defineProperty(g, 'AudioContext', { value: FakeContext, configurable: true, writable: true });
  const nav = {
    mediaDevices: {
      getUserMedia: function (): Promise<FakeStream> {
        world.gumCalls.push(world.t);
        world.log.push({ t: world.t, what: 'ask' });
        if (world.gum === 'hang') {
          return new Promise(function (resolve) {
            world.asking.push(function () { const s = new FakeStream(); world.streams.push(s); resolve(s); });
          });
        }
        if (world.gum === 'deny') return Promise.reject({ name: 'NotAllowedError' });
        if (world.gum === 'notfound') return Promise.reject({ name: 'NotFoundError' });
        const s = new FakeStream();
        world.streams.push(s);
        return Promise.resolve(s);
      },
    },
  };
  Object.defineProperty(g, 'navigator', { value: nav, configurable: true, writable: true });
  // The code under test may read the time from performance.now(): keep it on world.t
  Object.defineProperty(performance, 'now', { value: function () { return world.t * 1000; }, configurable: true, writable: true });
}

export async function flush(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

/** A groove signal: kicks every `beat` seconds with sustained bass, mid and hats. */
export function groove(beat: number, from = 0): Gen {
  return function (t: number): [number, number, number] {
    const p = ((t - from) % beat + beat) % beat;
    const kick = 0.2 * Math.exp(-p / 0.06);
    return [0.004 + kick, 0.003, 0.0008 + 0.004 * Math.exp(-Math.abs(p - beat / 2) / 0.02)];
  };
}

/** A breakdown: no kicks, little bass, a pad in the mids. */
export function breakdown(): Gen {
  return function (): [number, number, number] { return [0.0002, 0.002, 0.0004]; };
}
