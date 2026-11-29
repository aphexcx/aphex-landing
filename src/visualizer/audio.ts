// Microphone analysis for the live visualizer: onset (kick) detection,
// BPM estimation, a beat clock that keeps time through gaps, and
// breakdown / drop detection. Designed to run unattended for hours:
// it reconnects the mic if it drops and free-runs when there is no input.
// What it says about its input comes from samples actually arriving.

export interface AudioFrame {
  time: number;
  dt: number;
  // Tempo
  bpm: number;
  beatPos: number;     // continuous beat counter (beats since start)
  beatPhase: number;   // 0..1 within the current beat
  beatIndex: number;   // integer beat count since the last phrase reset
  beatInBar: number;   // 0..3
  barPhase: number;    // 0..1 within the bar
  beat: number;        // 1 on the beat, decays across it (clock-driven)
  kick: number;        // 1 on a detected kick, decays fast (reactive)
  // Levels, normalized to the room (0..1-ish, can exceed 1 briefly)
  bass: number;
  mid: number;
  high: number;
  level: number;
  intensity: number;   // how hard visuals should pump; low in breakdowns
  dropFlash: number;   // 1 at a drop, decays over ~2s
  // State
  micState: 'off' | 'pending' | 'live' | 'denied' | 'error';
  hasSignal: boolean;
  locked: boolean;     // tempo confidently tracked from the music
  confidence: number;
  breakdown: boolean;
  // Events, true for exactly one frame
  onBeat: boolean;
  onKick: boolean;     // a kick/onset was heard this frame
  onBar: boolean;
  onPhrase: boolean;   // every 16 beats
  onDrop: boolean;
  onBreakdown: boolean;
}

const MIN_BPM = 85;
const MAX_BPM = 170;
const DEFAULT_BPM = 124;
const HOP = 512;            // samples per analysis hop (~10.7ms at 48kHz)
const QUEUE_BLOCKS = 512;   // ~5s of hops
const SPANS = [1, 2, 0.5, 4, 3];
const SPAN_W = [1, 0.8, 0.5, 0.6, 0.5];
const HEAR_SEC = 1;   // no hop for this long: nothing is heard, whatever the last hop said
const STALL_SEC = 2;  // no hop for this long with an input attached: recover it
const SPARE_SEC = 2;  // a replacement input gets this long to deliver its first hop

/** One analysis graph: what the engine hears, or a replacement waiting to take over. */
interface Input {
  ctx: AudioContext;
  stream: MediaStream | null; // null for a source the page made itself (demo)
  nodes: AudioNode[];
  proc: ScriptProcessorNode;
}

function noop(): void { /* */ }

function newContext(): AudioContext | null {
  const w = window as Window & { webkitAudioContext?: typeof AudioContext };
  const Ctx = window.AudioContext || w.webkitAudioContext;
  try { return Ctx ? new Ctx() : null; } catch (e) { return null; }
}

function ema(dt: number, tau: number): number {
  return 1 - Math.exp(-dt / tau);
}

export class AudioEngine {
  private ctx: AudioContext | null = null; // the context inputs are built on (made in a gesture when possible)
  private input: Input | null = null;      // what the analysis hears
  private spare: Input | null = null;      // a replacement: takes over with its first hop, until then the input stays
  private spareAt = 0;
  // Band energies arrive here from the audio callback, one triple per hop
  private queue = new Float32Array(QUEUE_BLOCKS * 3);
  private qHead = 0;
  private qLen = 0;
  private produced = 0;      // hops measured so far (the audio sample clock)
  private clockOffset = NaN; // render time minus audio time
  private lastHopAt = -1e9;  // when the audio callback last delivered hops, on the page's clock
  private drainedAt = -1e9;  // when a frame last drained hops (for the sample-clock offset)
  // The page's clock is performance.now()/1000 - epoch: the clock update() and watchdog() are given
  // (they keep epoch exact), read here where no time is given, as in the audio callback
  private epoch = performance.now() / 1000;
  private hop = HOP / 48000;
  private sB = -100; private sM = -100; private sH = -100; // smoothed band levels (dB)
  private signal = false;
  private requesting = false;
  private refused = false;   // the last request was refused: not asked again without a gesture
  private recoverStep = 0;
  private lastStartAttempt = -1e9;
  private silentSince = 0;

  // Onset detection
  private odfMean = 0;
  private odfVar = 0;
  private odfPrev = 0;
  private odfPrev2 = 0;
  private lastOnset = -1;
  private onsetTimes: number[] = [];
  private onsetStrengths: number[] = [];
  private kickEnv = 0;
  private frameDt = 0;
  private bfMean = 0;
  private bfVar = 0;
  private bfPrev = 0;
  private lastKick = -1e9;
  private kickTimes: number[] = [];

  // Tempo
  private bpm = DEFAULT_BPM;
  private candidate = DEFAULT_BPM;
  private candidateHits = 0;
  private confidence = 0;
  private lastTempoEst = 0;
  private hist = new Float32Array((MAX_BPM - MIN_BPM) * 2 + 1); // 0.5 BPM bins
  private lastMatchedOnset = -1e9;

  // Beat clock
  private beatPos = 0;
  private lastBeatInt = 0;
  private phraseOrigin = 0;
  private phaseC = 0; // circular mean of onset phase error (cos, sin)
  private phaseS = 0;

  // Levels
  private bassFast = 0;
  private bassMid = 0;
  private midMid = 0;
  private highMid = 0;
  private levelMid = 0;
  private bassRef = 1e-6;
  private midRef = 1e-6;
  private highRef = 1e-6;
  private levelRef = 1e-6;
  private intensity = 0.6;

  // Drop detection
  private lowSince = 0;      // when the kick first fell away
  private inBreakdown = true; // until the first kicks arrive
  private lastDrop = -1e9;
  private dropEnv = 0;
  private startTime = -1;

  state: AudioFrame['micState'] = 'off';

  readonly frame: AudioFrame = {
    time: 0, dt: 0, bpm: DEFAULT_BPM, beatPos: 0, beatPhase: 0, beatIndex: 0,
    beatInBar: 0, barPhase: 0, beat: 0, kick: 0, bass: 0, mid: 0, high: 0,
    level: 0, intensity: 0.6, dropFlash: 0, micState: 'off', hasSignal: false,
    locked: false, confidence: 0, breakdown: false, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false,
  };

  /**
   * Ask for the mic. Safe to call repeatedly; it only acts when needed. With an
   * input attached the new stream is a replacement: the input stays until the
   * new one is heard, and a failure leaves the input and its state as they were.
   */
  start(): void {
    if (this.requesting) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (!this.input) this.state = 'error';
      return;
    }
    this.requesting = true;
    this.lastStartAttempt = this.clock();
    if (!this.input) this.state = 'pending';
    const self = this;
    navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    }).then(function (stream) {
      self.requesting = false;
      self.attach(stream);
    }).catch(function (err: { name?: string }) {
      self.requesting = false;
      const denied = !!err && err.name === 'NotAllowedError';
      if (denied) self.refused = true; // asked again only after a gesture (poke)
      if (!self.input) self.state = denied ? 'denied' : 'error';
    });
  }

  /** Analyse an existing node instead of the mic (demo mode). */
  useSource(ctx: AudioContext, node: AudioNode): void {
    this.ctx = ctx;
    this.use(this.connect(ctx, node, null));
  }

  private clock(): number { return performance.now() / 1000 - this.epoch; }

  private hearing(): boolean { return this.input !== null && this.clock() - this.lastHopAt < HEAR_SEC; }

  private attach(stream: MediaStream): void {
    // The new stream goes on a context that runs and delivers (no gesture needed), else on the one
    // the page has when it has no input; a context of its own only when neither will do
    const ctx0 = this.ctx && this.ctx.state !== 'closed' ? this.ctx : null;
    const reuse = ctx0 && (this.input ? ctx0.state === 'running' && this.hearing() : true) ? ctx0 : null;
    const ctx = reuse || newContext();
    if (!ctx || !this.build(ctx, stream)) {
      stream.getTracks().forEach(function (t) { t.stop(); });
      if (ctx && ctx !== reuse) ctx.close().catch(noop);
      if (!this.input) this.state = 'error';
      return;
    }
    const self = this;
    stream.getAudioTracks().forEach(function (t) {
      t.addEventListener('ended', function () {
        // Device unplugged / switched: the watchdog will re-request it
        if (self.spare && self.spare.stream === stream) { const sp = self.spare; self.spare = null; self.release(sp); }
        if (self.input && self.input.stream === stream) {
          const old = self.input;
          self.input = null;
          self.release(old);
          if (self.spare) self.use(self.spare); // a replacement on its way takes over now
          else self.state = 'error';
        }
      });
    });
    if (ctx.state === 'suspended') ctx.resume().catch(noop);
  }

  /** An input on ctx from stream: the input at once if there is none, else a spare. Leaves nothing behind if it throws. */
  private build(ctx: AudioContext, stream: MediaStream): boolean {
    let src: AudioNode | null = null;
    try {
      src = ctx.createMediaStreamSource(stream);
      const inp = this.connect(ctx, src, stream);
      if (!this.input) this.use(inp);
      else {
        if (this.spare) { const old = this.spare; this.spare = null; this.release(old); }
        this.spare = inp;
        this.spareAt = this.clock();
      }
      return true;
    } catch (e) {
      if (src) { try { src.disconnect(); } catch (e2) { /* already gone */ } }
      return false;
    }
  }

  /**
   * Split the input into bass / mid / high with filters and measure each
   * band's energy every ~10ms in an audio callback. The callback sees every
   * sample even when rendering is slow, so no kick is ever missed and onset
   * times do not depend on the frame rate.
   */
  private connect(ctx: AudioContext, src: AudioNode, stream: MediaStream | null): Input {
    const mk = function (type: BiquadFilterType, hz: number): BiquadFilterNode {
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = hz; f.Q.value = 0.707;
      return f;
    };
    const lo = mk('lowpass', 150), lo2 = mk('lowpass', 150);
    const midA = mk('highpass', 200), midB = mk('lowpass', 2000);
    const hi = mk('highpass', 2500);
    const merger = ctx.createChannelMerger(3);
    src.connect(lo); lo.connect(lo2); lo2.connect(merger, 0, 0);
    src.connect(midA); midA.connect(midB); midB.connect(merger, 0, 1);
    src.connect(hi); hi.connect(merger, 0, 2);
    const proc = ctx.createScriptProcessor(HOP * 2, 3, 1);
    const mute = ctx.createGain();
    mute.gain.value = 0; // the processor must reach the destination to run; it stays silent
    merger.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
    const self = this;
    const inp: Input = { ctx, stream, nodes: [src, lo, lo2, midA, midB, hi, merger, proc, mute], proc };
    proc.onaudioprocess = function (e: AudioProcessingEvent): void {
      // Only the input is heard; a spare takes over with its first hop
      if (inp !== self.input) { if (inp !== self.spare) return; self.use(inp); }
      const ib = e.inputBuffer;
      const n = ib.length;
      const c0 = ib.getChannelData(0);
      const c1 = ib.numberOfChannels > 1 ? ib.getChannelData(1) : c0;
      const c2 = ib.numberOfChannels > 2 ? ib.getChannelData(2) : c0;
      for (let o = 0; o + HOP <= n; o += HOP) {
        let a = 0, b = 0, c = 0;
        for (let i = o; i < o + HOP; i++) { a += c0[i] * c0[i]; b += c1[i] * c1[i]; c += c2[i] * c2[i]; }
        if (self.qLen === QUEUE_BLOCKS) { self.qHead = (self.qHead + 1) % QUEUE_BLOCKS; self.qLen--; }
        const w = ((self.qHead + self.qLen) % QUEUE_BLOCKS) * 3;
        self.queue[w] = a / HOP; self.queue[w + 1] = b / HOP; self.queue[w + 2] = c / HOP;
        self.qLen++;
        self.produced++;
      }
      self.lastHopAt = self.clock(); // when samples arrive is stamped where they arrive
    };
    return inp;
  }

  /** Make inp the input the analysis hears, taking the old one down. */
  private use(inp: Input): void {
    const old = this.input;
    const before = this.ctx;
    this.input = inp;
    if (this.spare === inp) this.spare = null;
    this.ctx = inp.ctx;
    if (old) this.release(old);
    if (before) this.closeUnused(before); // e.g. the context of an input whose track ended while this one was a spare
    this.hop = HOP / inp.ctx.sampleRate;
    this.qLen = 0;
    this.produced = 0;
    this.clockOffset = NaN;
    this.silentSince = 0;
    this.signal = false;
    this.state = 'live';
  }

  /** Take an input down, keeping the stream or context the input or spare still uses. */
  private release(inp: Input): void {
    inp.proc.onaudioprocess = null;
    inp.nodes.forEach(function (n) { try { n.disconnect(); } catch (e) { /* already gone */ } });
    const keep = [this.input, this.spare].filter(function (k) { return k !== null && k !== inp; }) as Input[];
    if (inp.stream && !keep.some(function (k) { return k.stream === inp.stream; })) {
      inp.stream.getTracks().forEach(function (t) { t.stop(); });
    }
    this.closeUnused(inp.ctx);
  }

  /** Close a context nothing uses: not the input, not the spare, not the one inputs are built on. */
  private closeUnused(ctx: AudioContext): void {
    if (ctx === this.ctx || (this.input && this.input.ctx === ctx) || (this.spare && this.spare.ctx === ctx)) return;
    if (ctx.state !== 'closed') ctx.close().catch(noop);
  }

  /**
   * Call on any user gesture. It ends in a context that runs with the current
   * stream on it, whatever it finds (a browser may hold a context made or
   * resumed outside a gesture): a held one is resumed inside the gesture; a
   * closed one, or one that delivers nothing, gives way to a context made in
   * the gesture with the current stream on it; with no input it makes or
   * resumes a context and asks for the mic, also after a refusal.
   */
  poke(): void {
    this.refused = false;
    const inp = this.input;
    if (!inp) {
      if (!this.ctx || this.ctx.state === 'closed') this.ctx = newContext();
    } else if (inp.stream && !this.hearing() && inp.ctx.state !== 'suspended') {
      const ctx = newContext();
      if (ctx && !this.build(ctx, inp.stream)) ctx.close().catch(noop);
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(noop);
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(noop);
    if (this.spare && this.spare.ctx.state === 'suspended') this.spare.ctx.resume().catch(noop);
    if (!this.input) this.start();
  }

  /** Run every few seconds, on the clock update() is given: keeps the mic alive through long sets. */
  watchdog(time: number): void {
    this.epoch = performance.now() / 1000 - time;
    // A replacement that has not delivered by now never will: drop it, the input stays
    if (this.spare && time - this.spareAt > SPARE_SEC) { const sp = this.spare; this.spare = null; this.release(sp); }
    const inp = this.input;
    if (!inp) {
      if (!this.refused && time - this.lastStartAttempt > 5) this.start();
      return;
    }
    if (!inp.stream) return; // a source the page made itself (demo)
    if (time - this.lastHopAt < STALL_SEC) {
      this.recoverStep = 0;
      // A live track delivering pure digital silence for a long time usually
      // means the input device changed under us; re-open it occasionally.
      if (this.silentSince > 0 && time - this.silentSince > 30 && time - this.lastStartAttempt > 60 && !this.refused) {
        this.start();
      }
      return;
    }
    // Nothing arrives although an input is attached: recover in steps. Each look (every 3 s) runs the
    // next step that can work in the state it finds, passing over those that cannot; after the last,
    // the ladder starts again from the top. One step per look: it never spins and never gives up.
    if (this.spare) return; // the last step's replacement is still on its way
    for (let k = 0; k < 3; k++) {
      const step = this.recoverStep++ % 3;
      const st = inp.ctx.state;
      if (step === 0 && st !== 'running' && st !== 'closed') {
        inp.ctx.resume().catch(noop); // 1. resume a context that can be resumed
        return;
      }
      if (step === 1 && st === 'running' && this.build(inp.ctx, inp.stream)) return; // 2. a new graph on the same context and stream
      if (step === 2 && !this.refused && !this.requesting) {
        this.start(); // 3. a new stream, on a new context (this one delivers nothing)
        return;
      }
    }
  }

  update(time: number, dt: number): AudioFrame {
    const f = this.frame;
    this.epoch = performance.now() / 1000 - time;
    if (this.startTime < 0) this.startTime = time;
    f.time = time;
    f.dt = dt;
    f.onBeat = f.onKick = f.onBar = f.onPhrase = f.onDrop = f.onBreakdown = false;
    this.frameDt = dt;

    // ---- Drain the audio callback's queue: onsets, kicks, levels ----
    let n = this.qLen;
    // Heard = hops arrived (the callback stamps when) within the last second. Hops that
    // arrived before that and were never drained (a hidden tab) are history, not input.
    const hearing = this.input !== null && time - this.lastHopAt < HEAR_SEC;
    if (!hearing && n > 0) {
      this.qHead = (this.qHead + n) % QUEUE_BLOCKS;
      this.qLen = 0;
      n = 0;
    }
    const maxBlocks = Math.ceil(1 / this.hop);
    if (n > maxBlocks) { // long stall (tab was hidden): only the last second matters
      this.qHead = (this.qHead + n - maxBlocks) % QUEUE_BLOCKS;
      this.qLen -= n - maxBlocks;
      n = maxBlocks;
    }
    // Time-stamp hops by the audio sample clock, not by when the frame
    // happened to run: the newest hop ended "now" at the latest, so the
    // smallest offset seen is the true one (it may drift up slowly).
    // Only measured while hops are arriving; a gap (context suspended,
    // not started yet) throws the old offset away.
    if (n > 0) {
      const cand = time - this.produced * this.hop;
      if (time - this.drainedAt > 0.25 || !(Math.abs(cand - this.clockOffset) < 0.5)) this.clockOffset = cand;
      else this.clockOffset = Math.min(cand, this.clockOffset + dt * 0.001);
      this.drainedAt = time;
    }
    const base = this.clockOffset + (this.produced - n + 1) * this.hop;
    for (let k = 0; k < n; k++) {
      const r = this.qHead * 3;
      this.block(base + k * this.hop, time, this.queue[r], this.queue[r + 1], this.queue[r + 2]);
      this.qHead = (this.qHead + 1) % QUEUE_BLOCKS;
      this.qLen--;
    }
    if (!hearing) this.signal = false; // nothing arrives: no signal, whatever the last hop said
    const signal = this.signal;
    if (hearing && !signal) { if (this.silentSince === 0) this.silentSince = time; }
    else this.silentSince = 0;
    while (this.kickTimes.length && time - this.kickTimes[0] > 2.5) this.kickTimes.shift();
    // 'live' only while hops arrive; an input that delivers nothing is as good as off
    f.micState = !this.input ? this.state : hearing ? 'live' : 'off';
    f.hasSignal = signal;

    // ---- Tempo estimate (twice a second) ----
    if (time - this.lastTempoEst > 0.5) {
      this.lastTempoEst = time;
      this.estimateTempo(time);
    }

    // ---- Beat clock ----
    // Circular-mean phase correction: pulls the clock onto the kicks
    // smoothly, and also escapes being locked to the off-beat.
    const corr = Math.atan2(this.phaseS, this.phaseC) / (2 * Math.PI); // -0.5..0.5 beats
    const mag = Math.sqrt(this.phaseC * this.phaseC + this.phaseS * this.phaseS);
    const maxStep = 0.6 * dt; // beats per second of correction
    let step = corr * Math.min(1, mag) * ema(dt, 0.35);
    if (step > maxStep) step = maxStep; else if (step < -maxStep) step = -maxStep;
    this.beatPos += dt * this.bpm / 60 - step;
    // Remove applied correction from the accumulator (rotate it back)
    const rot = step * 2 * Math.PI;
    const c = Math.cos(rot), s = Math.sin(rot);
    const nc = this.phaseC * c + this.phaseS * s;
    const ns = this.phaseS * c - this.phaseC * s;
    const decay = Math.exp(-dt / 4);
    this.phaseC = nc * decay;
    this.phaseS = ns * decay;

    f.bpm = this.bpm;
    f.locked = this.confidence > 0.1 && time - this.lastMatchedOnset < 4;
    f.confidence = this.confidence;
    this.kickEnv *= Math.exp(-dt * 9);
    f.kick = this.kickEnv;

    // ---- Levels, normalized against a slowly adapting room reference ----
    this.bassRef = adaptRef(this.bassRef, this.bassMid, dt);
    this.midRef = adaptRef(this.midRef, this.midMid, dt);
    this.highRef = adaptRef(this.highRef, this.highMid, dt);
    this.levelRef = adaptRef(this.levelRef, this.levelMid, dt);
    f.bass = soft(this.bassFast / this.bassRef);
    f.mid = soft(this.midMid / this.midRef);
    f.high = soft(this.highMid / this.highRef);
    f.level = soft(this.levelMid / this.levelRef);

    // ---- Breakdown / drop ----
    const ratio = this.bassMid / this.bassRef;      // sustained bass vs the room's loud level
    const fastRatio = this.bassFast / this.bassRef;
    const warm = time - this.startTime > 10;
    // "Low" = the kick drum is gone: either the bass fell away, or there is
    // still sub-bass but nothing is hitting in it (pads, sustained notes).
    const beatSec = 60 / this.bpm;
    const kickless = time - this.lastKick > Math.max(1.6, beatSec * 3.5);
    const kicking = this.kickTimes.length >= 3;
    // Nothing arrives: no breakdown, and time without input never counts towards one
    if (!hearing) { this.inBreakdown = false; this.lowSince = -1; }
    if (!signal || ratio < 0.22 || kickless) {
      if (this.lowSince < 0) this.lowSince = time;
      if (!this.inBreakdown && time - this.lowSince > 3 && warm) {
        this.inBreakdown = true;
        f.onBreakdown = true;
      }
    } else if (!this.inBreakdown && ratio > 0.4 && kicking) {
      this.lowSince = -1;
    }
    // Drop: the kick slams back in with full bass after a real breakdown
    if (this.inBreakdown && signal && fastRatio > 0.55 && time - this.lastKick < 0.25) {
      const long = this.lowSince > 0 && time - this.lowSince > 6;
      this.inBreakdown = false;
      this.lowSince = -1;
      if (long && time - this.lastDrop > 20) {
        this.lastDrop = time;
        f.onDrop = true;
        this.dropEnv = 1;
        // The drop lands on a downbeat: start a new phrase here (published below)
        this.beatPos = Math.round(this.beatPos);
        this.phraseOrigin = this.beatPos;
        this.lastBeatInt = this.beatPos - 1; // so this frame starts a beat, a bar and a phrase
      }
    }

    // ---- Publish the beat clock, after every adjustment this frame made to it ----
    const beatInt = Math.floor(this.beatPos);
    if (beatInt > this.lastBeatInt) {
      this.lastBeatInt = beatInt;
      f.onBeat = true;
    }
    const rel = this.beatPos - this.phraseOrigin;
    const relInt = Math.floor(rel);
    f.beatPos = this.beatPos;
    f.beatPhase = this.beatPos - beatInt;
    f.beatIndex = relInt;
    f.beatInBar = ((relInt % 4) + 4) % 4;
    f.barPhase = (f.beatInBar + f.beatPhase) / 4;
    if (f.onBeat && f.beatInBar === 0) f.onBar = true;
    if (f.onBeat && ((relInt % 16) + 16) % 16 === 0) f.onPhrase = true;
    f.beat = Math.exp(-f.beatPhase * 5.0);

    f.breakdown = this.inBreakdown;
    this.dropEnv *= Math.exp(-dt / 0.7);
    f.dropFlash = this.dropEnv;

    // Intensity: 0.15 in breakdowns / silence, ~1 when the floor is going
    let target: number;
    if (f.micState !== 'live') target = 0.65; // no mic, or nothing arrives: keep a lively default
    else if (!signal) target = 0.25;
    else if (this.inBreakdown) target = 0.18;
    else target = Math.max(0.15, Math.min(1.1, 0.25 + 0.85 * Math.min(1.2, ratio)));
    this.intensity += ema(dt, target > this.intensity ? 0.3 : 1.5) * (target - this.intensity);
    f.intensity = this.intensity;
    return f;
  }

  /** One ~10ms hop of band energies (mean square per band). */
  private block(t: number, now: number, eB: number, eM: number, eH: number): void {
    const dt = this.hop;
    const dB = 10 * Math.log10(eB + 1e-10);
    const dM = 10 * Math.log10(eM + 1e-10);
    const dH = 10 * Math.log10(eH + 1e-10);
    this.signal = Math.max(dB, dM, dH) > -72;
    // Flux = how far each band jumped above its own recent level
    const fB = Math.max(0, dB - this.sB);
    const fM = Math.max(0, dM - this.sM);
    const fH = Math.max(0, dH - this.sH);
    const k = ema(dt, 0.03);
    this.sB += k * (dB - this.sB); this.sM += k * (dM - this.sM); this.sH += k * (dH - this.sH);
    const odf = fB + 0.35 * (fM + fH);

    const aOdf = ema(dt, 1.2);
    this.odfMean += aOdf * (odf - this.odfMean);
    const dv = odf - this.odfMean;
    this.odfVar += aOdf * (dv * dv - this.odfVar);
    this.bfMean += aOdf * (fB - this.bfMean);
    const db = fB - this.bfMean;
    this.bfVar += aOdf * (db * db - this.bfVar);
    const thresh = this.odfMean + 1.5 * Math.sqrt(this.odfVar) + 2.0;
    // Peak picking on the previous hop
    const p = this.odfPrev;
    if (this.signal && p > thresh && p >= odf && p > this.odfPrev2 && t - this.lastOnset > 0.1) {
      this.onOnset(t - dt, now, (p - this.odfMean) / (Math.sqrt(this.odfVar) + 1e-6));
      // A kick is an onset that is also a clear jump in the bass band
      if (Math.max(this.bfPrev, fB) > this.bfMean + 1.5 * Math.sqrt(this.bfVar) + 4.0) {
        this.lastKick = t;
        this.kickTimes.push(t);
      }
    }
    this.bfPrev = fB;
    this.odfPrev2 = this.odfPrev;
    this.odfPrev = odf;

    this.bassFast += ema(dt, 0.25) * (eB - this.bassFast);
    this.bassMid += ema(dt, 1.5) * (eB - this.bassMid);
    this.midMid += ema(dt, 0.3) * (eM - this.midMid);
    this.highMid += ema(dt, 0.2) * (eH - this.highMid);
    this.levelMid += ema(dt, 0.5) * (eB + eM + eH - this.levelMid);
  }

  private onOnset(t: number, now: number, strength: number): void {
    this.lastOnset = t;
    this.kickEnv = 1;
    this.frame.onKick = true;
    const w = Math.min(4, Math.max(0.5, strength));
    this.onsetTimes.push(t);
    this.onsetStrengths.push(w);
    while (this.onsetTimes.length > 0 && t - this.onsetTimes[0] > 10) {
      this.onsetTimes.shift();
      this.onsetStrengths.shift();
    }
    // Phase error of this onset relative to the beat clock
    // Where the beat clock stood when the onset happened (it is slightly in the past)
    // beatPos has not been advanced for this frame yet, so project it to "now" first
    const at = this.beatPos + (this.frameDt - (now - t)) * this.bpm / 60;
    const e = at - Math.round(at); // -0.5..0.5
    const ang = e * 2 * Math.PI;
    this.phaseC += Math.cos(ang) * w * 0.25;
    this.phaseS += Math.sin(ang) * w * 0.25;
    if (Math.abs(e) < 0.18) this.lastMatchedOnset = t;
  }

  private estimateTempo(now: number): void {
    const ts = this.onsetTimes;
    const ws = this.onsetStrengths;
    const n = ts.length;
    if (n < 6) { this.confidence *= 0.7; return; }
    // Comb fit: for every candidate tempo, how many onset-to-onset gaps are
    // a whole number of beats long? Each fit is scored against what random
    // gaps would get by chance, so double tempo does not win by default.
    const h = this.hist; // 0.5 BPM steps
    const SIG = 0.012;
    let best = 0, bestV = -1e9, totalW = 0;
    for (let i = 0; i < n; i++) {
      const lim = Math.min(n, i + 16);
      for (let j = i + 1; j < lim; j++) {
        const d = ts[j] - ts[i];
        if (d > 0.15 && d < 4) totalW += ws[i] * ws[j] * Math.exp(-(now - ts[j]) / 6);
      }
    }
    if (totalW <= 0) return;
    for (let c = 0; c < h.length; c++) {
      const P = 60 / (MIN_BPM + c * 0.5);
      const chance = 2.5 * SIG / P;
      let sc = 0;
      for (let i = 0; i < n; i++) {
        const lim = Math.min(n, i + 16);
        for (let j = i + 1; j < lim; j++) {
          const d = ts[j] - ts[i];
          if (d < 0.15 || d > 4) continue;
          const w = ws[i] * ws[j] * Math.exp(-(now - ts[j]) / 6);
          const r = d / P;
          const m = Math.round(r);
          if (m < 1) { sc -= w * chance; continue; }
          const err = (r - m) * P;
          sc += w * (Math.exp(-err * err / (2 * SIG * SIG)) - chance);
        }
      }
      h[c] = sc;
      if (sc > bestV) { bestV = sc; best = c; }
    }
    // Sub-bin refine (parabolic)
    let off = 0;
    if (best > 0 && best < h.length - 1) {
      const a = h[best - 1], b = h[best], c = h[best + 1];
      const den = a - 2 * b + c;
      if (den !== 0) off = 0.5 * (a - c) / den;
    }
    const est = MIN_BPM + (best + off) / 2;
    const conf = Math.max(0, bestV / totalW); // share of gaps that fit the grid
    this.confidence += 0.3 * (Math.min(1, conf) - this.confidence);

    if (Math.abs(est - this.bpm) / this.bpm < 0.03) {
      this.bpm += 0.12 * (est - this.bpm);
      this.candidateHits = 0;
    } else if (Math.abs(est - this.candidate) / this.candidate < 0.03) {
      this.candidateHits++;
      // A jump to 2/3, 3/4, 4/3 or 3/2 of a tempo we were happy with is
      // usually the same track heard through its off-beats: be very slow
      // to believe it.
      const ratio = est / this.bpm;
      const alias = [2 / 3, 3 / 4, 4 / 3, 3 / 2].some(function (r) { return Math.abs(ratio / r - 1) < 0.04; });
      if (this.candidateHits >= (alias ? 24 : 4) && conf > 0.1) {
        this.bpm = est;
        this.candidateHits = 0;
      }
    } else {
      this.candidate = est;
      this.candidateHits = 1;
    }
  }
}

/** Room reference: rises within ~1s to the current level, falls over ~2min. */
function adaptRef(ref: number, v: number, dt: number): number {
  const floor = 1e-9;
  if (v > ref) ref += ema(dt, 0.8) * (v - ref);
  else ref *= Math.exp(-dt / 120);
  return Math.max(ref, floor);
}

/** Map a ratio (1 = room's loud level) to a soft 0..~1.3 curve. */
function soft(x: number): number {
  if (!(x > 0)) return 0;
  return Math.min(1.5, Math.pow(x, 0.6));
}
