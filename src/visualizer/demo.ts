// ?demo — a tiny silent drum machine feeding the analyser, so the visuals
// can be previewed without music. Nothing is sent to the speakers.
// The arrangement is one short track, so that a scene tells its whole story in it: 16 bars of groove, 8 bars of
// breakdown (no kick; the last 4 build up), the drop and 40 bars of groove after it. Then the next track.

export class DemoSource {
  ctx: AudioContext;
  output: GainNode;
  private noise: AudioBuffer;
  private next = 0;
  private step = 0; // 16th notes
  private readonly bpm = 126;
  /** The bar the kick stops, the bar the build begins, the drop's bar, and the bars of the whole loop. */
  static readonly BREAK = 16;
  static readonly BUILD = 20;
  static readonly DROP = 24;
  static readonly BARS = 64;

  constructor() {
    const w = window as Window & { webkitAudioContext?: typeof AudioContext };
    const Ctx = window.AudioContext || w.webkitAudioContext!;
    this.ctx = new Ctx();
    this.output = this.ctx.createGain();
    this.output.gain.value = 0.8; // analysed only, never connected to destination
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // A muted path to the destination keeps the graph clocked in all browsers
    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    this.output.connect(mute);
    mute.connect(this.ctx.destination);
    this.next = this.ctx.currentTime + 0.1;
    const self = this;
    setInterval(function () { self.schedule(); }, 50);
  }

  resume(): void {
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(function () { /* */ });
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (ctx.state !== 'running') { this.next = ctx.currentTime + 0.1; return; }
    const sixteenth = 60 / this.bpm / 4;
    // The timer stalled (a hidden tab): skip the steps that are past, keeping the arrangement's place in its loop
    if (this.next < ctx.currentTime) {
      const missed = Math.ceil((ctx.currentTime - this.next) / sixteenth);
      this.step += missed;
      this.next += missed * sixteenth;
    }
    while (this.next < ctx.currentTime + 0.2) {
      const s = this.step;
      const bar = Math.floor(s / 16) % DemoSource.BARS;
      const inBeat = s % 4;
      const groove = bar < DemoSource.BREAK || bar >= DemoSource.DROP;
      if (groove) {
        if (inBeat === 0) this.kick(this.next);
        if (inBeat === 2) { this.hat(this.next, 0.35); this.bass(this.next, sixteenth * 1.8); }
        else this.hat(this.next, 0.08);
      } else {
        if (s % 16 === 0) this.pad(this.next, sixteenth * 16);
        // A riser through most of the breakdown: what the detector hears the build by (build-ear.ts)
        if (s % 16 === 0 && bar === DemoSource.BREAK + 2) this.riser(this.next, sixteenth * 16 * (DemoSource.DROP - bar));
        if (bar >= DemoSource.BUILD) { // hats and a snare roll that rise and come closer together
          const up = (bar - DemoSource.BUILD + (s % 16) / 16) / (DemoSource.DROP - DemoSource.BUILD);
          this.hat(this.next, 0.05 + 0.25 * up);
          if (s % (up < 0.5 ? 4 : up < 0.75 ? 2 : 1) === 0) this.snare(this.next, 0.08 + 0.2 * up);
        }
      }
      this.next += sixteenth;
      this.step++;
    }
  }

  private env(t: number, peak: number, dur: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.output);
    return g;
  }

  private kick(t: number): void {
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    o.connect(this.env(t, 1, 0.4));
    o.start(t); o.stop(t + 0.45);
  }

  private hat(t: number, level: number): void {
    const n = this.ctx.createBufferSource();
    n.buffer = this.noise;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 7000;
    n.connect(hp); hp.connect(this.env(t, level, 0.06));
    n.start(t, Math.random() * 0.5); n.stop(t + 0.08);
  }

  private riser(t: number, dur: number): void {
    const n = this.ctx.createBufferSource();
    n.buffer = this.noise;
    n.loop = true;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 3000;
    const g = this.ctx.createGain();
    // No louder than the hats by its end: the engine would take it for the room's loud level, and the highs after it for nothing
    g.gain.setValueAtTime(0.005, t);
    g.gain.exponentialRampToValueAtTime(0.018, t + dur / 3);
    g.gain.exponentialRampToValueAtTime(0.032, t + dur - 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(hp); hp.connect(g); g.connect(this.output);
    n.start(t); n.stop(t + dur);
  }

  private snare(t: number, level: number): void {
    const n = this.ctx.createBufferSource();
    n.buffer = this.noise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 1800;
    n.connect(bp); bp.connect(this.env(t, level, 0.1));
    n.start(t, Math.random() * 0.5); n.stop(t + 0.12);
  }

  private bass(t: number, dur: number): void {
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth'; o.frequency.value = 55;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 300;
    o.connect(lp); lp.connect(this.env(t, 0.25, dur));
    o.start(t); o.stop(t + dur + 0.05);
  }

  private pad(t: number, dur: number): void {
    [220, 277.2, 329.6].forEach((f) => {
      const o = this.ctx.createOscillator();
      o.type = 'triangle'; o.frequency.value = f;
      o.connect(this.env(t, 0.06, dur));
      o.start(t); o.stop(t + dur + 0.05);
    });
  }
}
