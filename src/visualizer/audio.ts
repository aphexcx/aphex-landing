// Microphone analysis for the live visualizer: onset and kick detection,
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
  onKick: boolean;     // a kick was heard this frame
  onBar: boolean;
  onPhrase: boolean;   // every 16 beats
  onDrop: boolean;
  onBreakdown: boolean;
  onFalseReturn: boolean; // the kick that ended a breakdown was a lone hit: back in the breakdown
}

const MIN_BPM = 85;
const MAX_BPM = 170;
const DEFAULT_BPM = 124;
const HOP = 512;            // samples per analysis hop at 44.1 and 48 kHz (11.6 and 10.7 ms)
const QUEUE_BLOCKS = 512;   // ~5s of hops
const SPANS = [1, 2, 0.5, 4, 3];
const SPAN_W = [1, 0.8, 0.5, 0.6, 0.5];
// A kick: the bass band's flux peaks this many deviations above its own
// recent mean (relative to what the room sounds like now, at any level),
// plus a small floor so a steady tone's ripple is never a kick.
const KICK_SIGMA = 1.5;
const KICK_FLOOR_DB = 0.5;
// ...and is the loud moment of the bass: held above this times the band's
// average of the half second before it (which follows a turn of the master
// within a second). Two subs beating, a bass note between kicks and the
// tail of a sub drop climb out of their dips without getting there.
const KICK_OVER_AVG = 1;
// ...and the bass energy it adds (held over those hops) must reach this
// share of the mids' level: in a crowd's babble the bass band sits far
// under the mids and its own wobble is no kick.
const KICK_MID_SHARE = 0.2;
// Kicks at a tempo: three kicks evenly spaced (within this share of the
// spacing), from a kick on every beat at MAX_BPM to a half-time kick at
// 100 BPM (PULSE_MAX_SEC). Found from the kicks alone, so a tempo estimate
// thrown off by a quiet minute cannot hide them.
const PULSE_TOL = 0.08;
const PULSE_MAX_SEC = 1.2;
const KICK_MEMORY = 3; // seconds of kicks kept: three at PULSE_MAX_SEC
// After a return that did not stand, every return for this long waits for
// its proof inside the breakdown (no flash, no cut until it stands): a wrong
// return costs the audience one flash, never a storm.
const DOUBT_SEC = 20;
const HEAR_SEC = 1;   // no hop for this long: nothing is heard, whatever the last hop said
const STALL_SEC = 2;  // no hop for this long with an input attached: recover it
const SPARE_SEC = 2;  // a replacement input gets this long to deliver its first hop

/** One analysis graph on the page's context: what the engine hears, or a replacement waiting to take over. */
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

/**
 * Samples per analysis hop at a sample rate: 512, doubled at 88.2 and 96 kHz
 * and again at 176.4 and 192 kHz, so a hop is 10.7 to 11.6 ms at every rate
 * and every count of hops in the rules below means the same time.
 */
function hopSamples(rate: number): number {
  return HOP * Math.pow(2, Math.round(Math.log(Math.max(1, rate / 48000)) / Math.LN2));
}

function ema(dt: number, tau: number): number {
  return 1 - Math.exp(-dt / tau);
}

export class AudioEngine {
  // THE page's one context: made once (in the first gesture, or when the first stream arrives),
  // never closed or replaced by the engine; made again only if the browser closed it
  private ctx: AudioContext | null = null;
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
  private bfPrev2 = 0;
  private dBHist = [-100, -100];  // the bass band's level one and two hops back (dB)
  private sBHist = [-100, -100];  // its smoothed level two and three hops back
  private gainB = [0, 0, 0]; // new energy in the bass and mid bands, one to three hops back
  private gainM = [0, 0, 0];
  private lastKick = -1e9;
  private kSharePrev = 0;
  private kOverPrev = 0;
  private kickTimes: number[] = [];
  private kickPulse: boolean[] = [];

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
  private bassAvg = 0;  // the bass band's average of the last half second (for kicks)
  private avgHist = [0, 0]; // that average two and three hops back
  private midMid = 0;
  private highMid = 0;
  private levelMid = 0;
  private bassRef = 1e-6;
  private midRef = 1e-6;
  private highRef = 1e-6;
  private levelRef = 1e-6;
  private intensity = 0.6;

  // Drop detection
  private lowSince = -1;     // when the kick first fell away (-1: it has not)
  private inBreakdown = true; // until the first kicks arrive
  private backAt = -1;       // the kick that opened a return, until kicks at a tempo confirm it
  private backLowSince = -1;
  private backFlash = false;
  private backDoubt = false; // this return waits for its proof inside the breakdown
  private openedBy = -1e9;   // the kick that opened the last return (one kick opens one return)
  private lastWrong = -1e9;  // when a return last failed to stand
  private lastDrop = -1e9;
  private dropEnv = 0;
  private startTime = -1;

  state: AudioFrame['micState'] = 'off';

  readonly frame: AudioFrame = {
    time: 0, dt: 0, bpm: DEFAULT_BPM, beatPos: 0, beatPhase: 0, beatIndex: 0,
    beatInBar: 0, barPhase: 0, beat: 0, kick: 0, bass: 0, mid: 0, high: 0,
    level: 0, intensity: 0.6, dropFlash: 0, micState: 'off', hasSignal: false,
    locked: false, confidence: 0, breakdown: false, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false, onFalseReturn: false,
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

  /** The page's one context: made when first needed, and again only if the browser closed it. */
  private context(): AudioContext | null {
    if (!this.ctx || this.ctx.state === 'closed') this.ctx = newContext();
    return this.ctx;
  }

  private attach(stream: MediaStream): void {
    const ctx = this.context();
    if (!ctx || !this.build(ctx, stream)) {
      stream.getTracks().forEach(function (t) { t.stop(); });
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
          else self.state = self.refused ? 'denied' : 'error'; // refused: only a click and Allow bring it back
        }
      });
    });
    if (ctx.state === 'suspended') ctx.resume().catch(noop);
  }

  /**
   * An input on ctx from stream: the input at once if there is none (or `now`), else a spare that
   * takes over with its first hop. Leaves nothing behind if it throws.
   */
  private build(ctx: AudioContext, stream: MediaStream, now?: boolean): boolean {
    let src: AudioNode | null = null;
    try {
      src = ctx.createMediaStreamSource(stream);
      const inp = this.connect(ctx, src, stream);
      if (now || !this.input) this.use(inp);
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
    const hopN = hopSamples(ctx.sampleRate);
    const proc = ctx.createScriptProcessor(hopN * 2, 3, 1);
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
      for (let o = 0; o + hopN <= n; o += hopN) {
        let a = 0, b = 0, c = 0;
        for (let i = o; i < o + hopN; i++) { a += c0[i] * c0[i]; b += c1[i] * c1[i]; c += c2[i] * c2[i]; }
        if (self.qLen === QUEUE_BLOCKS) { self.qHead = (self.qHead + 1) % QUEUE_BLOCKS; self.qLen--; }
        const w = ((self.qHead + self.qLen) % QUEUE_BLOCKS) * 3;
        self.queue[w] = a / hopN; self.queue[w + 1] = b / hopN; self.queue[w + 2] = c / hopN;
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
    this.input = inp;
    if (this.spare === inp) this.spare = null;
    if (old) this.release(old);
    this.hop = hopSamples(inp.ctx.sampleRate) / inp.ctx.sampleRate;
    this.qLen = 0;
    this.produced = 0;
    this.clockOffset = NaN;
    this.silentSince = 0;
    this.signal = false;
    this.state = 'live';
  }

  /** Take an input's graph down, and its stream unless the input or spare still uses it. Never the context. */
  private release(inp: Input): void {
    inp.proc.onaudioprocess = null;
    inp.nodes.forEach(function (n) { try { n.disconnect(); } catch (e) { /* already gone */ } });
    const keep = [this.input, this.spare].filter(function (k) { return k !== null && k !== inp; }) as Input[];
    if (inp.stream && !keep.some(function (k) { return k.stream === inp.stream; })) {
      inp.stream.getTracks().forEach(function (t) { t.stop(); });
    }
  }

  /**
   * The context the input is on was closed (the engine never closes one: the browser did, or a
   * fault): make the page's context again and put the stream that is still live on it; ask for a
   * new stream only if there is none.
   */
  private reopen(): void {
    const ctx = this.context();
    const inp = this.input;
    const live = inp && inp.stream && inp.stream.getAudioTracks().some(function (t) { return t.readyState === 'live'; });
    if (ctx && inp && inp.stream && live && this.build(ctx, inp.stream, true)) {
      if (ctx.state === 'suspended') ctx.resume().catch(noop);
    } else if (!this.refused) this.start();
  }

  /**
   * Call on any user gesture: it ends in the page's context running with the current stream on it.
   * A closed context is seen by its state (before any question of how recent the last hop was) and
   * made again inside the gesture with the live stream on it; the context is made or resumed inside
   * the gesture; with no input it asks for the mic, also after a refusal.
   */
  poke(): void {
    this.refused = false;
    if (this.input && this.input.ctx.state === 'closed') this.reopen();
    const ctx = this.context();
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(noop);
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
    // A closed context is seen by its state, before any question of how recent the last hop was
    if (inp.ctx.state === 'closed') { this.reopen(); return; }
    if (time - this.lastHopAt < STALL_SEC) {
      this.recoverStep = 0;
      // A live track delivering pure digital silence for a long time usually
      // means the input device changed under us; re-open it occasionally.
      if (this.silentSince > 0 && time - this.silentSince > 30 && time - this.lastStartAttempt > 60 && !this.refused) {
        this.start();
      }
      return;
    }
    // Nothing arrives although an input is attached: recover in steps on the page's one context,
    // one step per look (every 3 s), so it never spins and never gives up.
    if (this.spare) return; // the last step's replacement is still on its way
    if (inp.ctx.state !== 'running') {
      // 1. Resume it. Until it runs (a browser may hold it until a click), a graph or a stream on it could not either
      inp.ctx.resume().catch(noop);
      return;
    }
    // 2. A new graph with the stream that is there; 3. a new stream on it. A refused request for a
    // new stream never stops the ladder from using the stream it has.
    if (this.recoverStep++ % 2 === 0 && this.build(inp.ctx, inp.stream)) return;
    if (!this.refused && !this.requesting) this.start();
  }

  update(time: number, dt: number): AudioFrame {
    const f = this.frame;
    this.epoch = performance.now() / 1000 - time;
    if (this.startTime < 0) this.startTime = time;
    f.time = time;
    f.dt = dt;
    f.onBeat = f.onKick = f.onBar = f.onPhrase = f.onDrop = f.onBreakdown = f.onFalseReturn = false;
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
    while (this.kickTimes.length && time - this.kickTimes[0] > KICK_MEMORY) {
      this.kickTimes.shift(); this.kickPulse.shift();
    }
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
    const warm = time - this.startTime > 10;
    // A breakdown is the kick being away, at any level: no kick for 3.5
    // beats (pads, held sub, risers, or the bass gone; the room's noise, a
    // held sub's beating and the notes between kicks are no kicks).
    const beatSec = 60 / this.bpm;
    const kickless = time - this.lastKick > Math.max(1.6, beatSec * 3.5);
    const kicking = this.kickTimes.length >= 3;
    // Nothing arrives: no breakdown, and time without input never counts towards one
    if (!hearing) { this.inBreakdown = false; this.lowSince = -1; this.backAt = -1; }
    if (!signal || kickless) {
      if (this.lowSince < 0) this.lowSince = time;
      if (!this.inBreakdown && time - this.lowSince > 3 && warm) {
        this.inBreakdown = true;
        f.onBreakdown = true;
      }
    } else if (!this.inBreakdown && kicking) {
      this.lowSince = -1;
    }
    // The kick is back: its first kick ends the breakdown on the spot, and
    // after a long one it is the drop. It stands, and spends the drop, only
    // when kicks at a tempo follow it; a lone hit, or hits with no tempo
    // between them, put the show back in its breakdown with the drop still
    // to come. One kick opens at most one return, and for DOUBT_SEC after a
    // return that did not stand, a return waits inside the breakdown and
    // drops only once it stands.
    if (this.backAt >= 0) {
      const back = this.backAt;
      const ks = this.kickTimes;
      const far = PULSE_MAX_SEC * (1 + PULSE_TOL);
      let confirmed = false, followed = false;
      for (let i = 0; i < ks.length; i++) {
        if (ks[i] <= back) continue;
        if (ks[i] - back <= far) followed = true;
        if (this.kickPulse[i]) confirmed = true;
      }
      // Proof can come until two spacings of a half-time kick have passed;
      // a hit that no kick follows within one spacing is alone
      const wait = (followed ? 2 * far : far) + 0.25;
      if (confirmed) {
        if (this.backDoubt) {
          this.inBreakdown = false;
          this.lowSince = -1;
          if (this.backFlash) this.drop(f, back, time);
        }
        if (this.backFlash) this.lastDrop = back;
        this.backAt = -1;
      } else if (time - back > wait) {
        if (!this.backDoubt) {
          this.inBreakdown = true;
          this.lowSince = this.backLowSince;
          f.onFalseReturn = true;
        }
        this.lastWrong = time;
        this.backAt = -1;
      }
    }
    if (this.inBreakdown && this.backAt < 0 && signal && time - this.lastKick < 0.25 && this.lastKick > this.openedBy) {
      const long = this.lowSince >= 0 && time - this.lowSince > 6;
      this.openedBy = this.lastKick;
      this.backAt = this.lastKick;
      this.backLowSince = this.lowSince;
      this.backFlash = long && time - this.lastDrop > 20;
      this.backDoubt = time - this.lastWrong < DOUBT_SEC;
      if (!this.backDoubt) {
        this.inBreakdown = false;
        this.lowSince = -1;
        if (this.backFlash) this.drop(f, this.backAt, time);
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
    const gB = Math.max(0, eB - Math.pow(10, this.sB / 10));
    const gM = Math.max(0, eM - Math.pow(10, this.sM / 10));
    // The kick's flux: how far the bass rose over its level of three hops
    // ago and stayed up for three hops (32 ms). A kick holds its bass for
    // 100 ms and more; the noise of a crowd or a mic jumps for a hop.
    const held = Math.min(dB, this.dBHist[0], this.dBHist[1]);
    const kf = Math.max(0, held - this.sBHist[1]);
    // ...the level it holds, against the band's average before it
    const kOver = Math.pow(10, held / 10) / (this.avgHist[1] + 1e-12);
    // ...and that rise in energy, against the mids' level
    const kShare = Math.pow(10, this.sBHist[1] / 10) * (Math.pow(10, kf / 10) - 1) / (Math.pow(10, this.sM / 10) + 1e-12);
    this.dBHist[1] = this.dBHist[0]; this.dBHist[0] = dB;
    this.sBHist[1] = this.sBHist[0]; this.sBHist[0] = this.sB;
    const k = ema(dt, 0.03);
    this.sB += k * (dB - this.sB); this.sM += k * (dM - this.sM); this.sH += k * (dH - this.sH);
    const odf = fB + 0.35 * (fM + fH);

    const aOdf = ema(dt, 1.2);
    this.odfMean += aOdf * (odf - this.odfMean);
    const dv = odf - this.odfMean;
    this.odfVar += aOdf * (dv * dv - this.odfVar);
    // (These measure the band's own wobble: a rise far past it is a kick or
    // a level change, and counts as 3 deviations plus 2 dB, or one jump out
    // of silence or one turn of the master would blind the detector to the
    // next kicks for seconds.)
    const kfs = Math.min(kf, this.bfMean + 3 * Math.sqrt(this.bfVar) + 2);
    this.bfMean += aOdf * (kfs - this.bfMean);
    const db = kfs - this.bfMean;
    this.bfVar += aOdf * (db * db - this.bfVar);
    const thresh = this.odfMean + 1.5 * Math.sqrt(this.odfVar) + 2.0;
    // Peak picking on the previous hop. Every onset feeds the tempo.
    const p = this.odfPrev;
    if (this.signal && p > thresh && p >= odf && p > this.odfPrev2) {
      this.onOnset(t - dt, (p - this.odfMean) / (Math.sqrt(this.odfVar) + 1e-6));
    }
    // A kick: a peak in the bass band's own (held) flux, clear of what the
    // bass is doing now, that brought more new energy to the bass than to
    // the mids over the hops it was held (a snare, a hat or a voice bring
    // theirs to the mids), a share of the mids' level and a level above the
    // band's average. The peak is the previous hop's; the kick started two
    // hops before it.
    const sd = Math.sqrt(this.bfVar);
    const q = this.bfPrev;
    const heldB = this.gainB[0] + this.gainB[1] + this.gainB[2];
    const heldM = this.gainM[0] + this.gainM[1] + this.gainM[2];
    if (this.signal && q > this.bfMean + KICK_SIGMA * sd + KICK_FLOOR_DB && q >= kf && q > this.bfPrev2 &&
        heldB > heldM && this.kSharePrev > KICK_MID_SHARE && this.kOverPrev > KICK_OVER_AVG && t - 3 * dt - this.lastKick > 0.1) {
      this.onKickHeard(t - 3 * dt, now, (q - this.bfMean) / (sd + 1e-6));
    }
    this.bfPrev2 = this.bfPrev;
    this.bfPrev = kf;
    this.kSharePrev = kShare;
    this.kOverPrev = kOver;
    this.gainB[2] = this.gainB[1]; this.gainB[1] = this.gainB[0]; this.gainB[0] = gB;
    this.gainM[2] = this.gainM[1]; this.gainM[1] = this.gainM[0]; this.gainM[0] = gM;
    this.odfPrev2 = this.odfPrev;
    this.odfPrev = odf;

    this.bassFast += ema(dt, 0.25) * (eB - this.bassFast);
    this.bassMid += ema(dt, 1.5) * (eB - this.bassMid);
    this.avgHist[1] = this.avgHist[0]; this.avgHist[0] = this.bassAvg;
    this.bassAvg += ema(dt, 0.5) * (eB - this.bassAvg);
    this.midMid += ema(dt, 0.3) * (eM - this.midMid);
    this.highMid += ema(dt, 0.2) * (eH - this.highMid);
    this.levelMid += ema(dt, 0.5) * (eB + eM + eH - this.levelMid);
  }

  /** The drop: the flash, and a new phrase from the kick it landed on (published below). */
  private drop(f: AudioFrame, at: number, time: number): void {
    f.onDrop = true;
    this.dropEnv = 1;
    this.beatPos = Math.round(this.beatPos);
    this.phraseOrigin = Math.round(this.beatPos - (time - at) * this.bpm / 60);
    this.lastBeatInt = this.beatPos - 1; // so this frame starts a beat (and a bar and a phrase when on the kick)
  }

  /** An onset (any sound starting): it feeds the tempo estimate only. */
  private onOnset(t: number, strength: number): void {
    if (t - this.lastOnset <= 0.1) return;
    this.lastOnset = t;
    const w = Math.min(4, Math.max(0.5, strength));
    this.onsetTimes.push(t);
    this.onsetStrengths.push(w);
    while (this.onsetTimes.length > 0 && t - this.onsetTimes[0] > 10) {
      this.onsetTimes.shift();
      this.onsetStrengths.shift();
    }
  }

  /**
   * A kick: the beat the picture moves to. Kicks alone steer the phase,
   * hold the lock, fire onKick and decide breakdowns and drops.
   * `strength`: deviations clear of the bass band's recent flux.
   */
  private onKickHeard(t: number, now: number, strength: number): void {
    // At a tempo: the third of three evenly spaced kicks
    const ks = this.kickTimes;
    let pulse = false;
    for (let j = ks.length - 1; j >= 0 && !pulse; j--) {
      const gap = t - ks[j];
      if (gap < 60 / MAX_BPM * (1 - PULSE_TOL)) continue;
      if (gap > PULSE_MAX_SEC * (1 + PULSE_TOL)) break;
      for (let i = j - 1; i >= 0; i--) {
        const d = ks[j] - ks[i] - gap;
        if (Math.abs(d) < PULSE_TOL * gap) { pulse = true; break; }
        if (d > 0) break;
      }
    }
    this.lastKick = t;
    this.kickTimes.push(t);
    this.kickPulse.push(pulse);
    this.kickEnv = 1;
    this.frame.onKick = true;
    this.onOnset(t, strength);
    const w = Math.min(4, Math.max(0.5, strength));
    // Phase error of this kick relative to the beat clock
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
