// Microphone analysis for the live visualizer: onset (kick) detection,
// BPM estimation, a beat clock that keeps time through gaps, and
// breakdown / drop detection. Designed to run unattended for hours:
// it reconnects the mic if it drops and free-runs when there is no input.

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
  onBar: boolean;
  onPhrase: boolean;   // every 16 beats
  onDrop: boolean;
  onBreakdown: boolean;
}

const MIN_BPM = 85;
const MAX_BPM = 170;
const DEFAULT_BPM = 124;

function ema(dt: number, tau: number): number {
  return 1 - Math.exp(-dt / tau);
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private spec: Float32Array | null = null;
  private prevSpec: Float32Array | null = null;
  private binHz = 23.4;
  private requesting = false;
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
    locked: false, confidence: 0, breakdown: false, onBeat: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false,
  };

  /** Ask for the mic. Safe to call repeatedly; it only acts when needed. */
  start(): void {
    if (this.requesting) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.state = 'error';
      return;
    }
    this.requesting = true;
    this.lastStartAttempt = performance.now() / 1000;
    if (this.state !== 'live') this.state = 'pending';
    const self = this;
    navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    }).then(function (stream) {
      self.requesting = false;
      self.attach(stream);
    }).catch(function (err: { name?: string }) {
      self.requesting = false;
      self.state = err && err.name === 'NotAllowedError' ? 'denied' : 'error';
    });
  }

  /** Analyse an existing node instead of the mic (demo mode). */
  useSource(ctx: AudioContext, node: AudioNode): void {
    this.ctx = ctx;
    this.connect(ctx, node);
    this.state = 'live';
  }

  private attach(stream: MediaStream): void {
    this.detach();
    const w = window as Window & { webkitAudioContext?: typeof AudioContext };
    const Ctx = window.AudioContext || w.webkitAudioContext;
    if (!Ctx) { this.state = 'error'; return; }
    if (!this.ctx || this.ctx.state === 'closed') this.ctx = new Ctx();
    const ctx = this.ctx;
    this.connect(ctx, ctx.createMediaStreamSource(stream));
    this.stream = stream;
    this.silentSince = 0;
    this.state = 'live';
    const self = this;
    stream.getAudioTracks().forEach(function (t) {
      t.addEventListener('ended', function () {
        // Device unplugged / switched: the watchdog will re-request it
        if (self.stream === stream) { self.detach(); self.state = 'error'; }
      });
    });
    if (ctx.state === 'suspended') ctx.resume().catch(function () { /* gesture needed */ });
  }

  private connect(ctx: AudioContext, src: AudioNode): void {
    const an = ctx.createAnalyser();
    an.fftSize = 2048;
    an.smoothingTimeConstant = 0;
    an.minDecibels = -100;
    an.maxDecibels = 0;
    src.connect(an);
    this.analyser = an;
    this.spec = new Float32Array(an.frequencyBinCount);
    this.prevSpec = new Float32Array(an.frequencyBinCount);
    this.binHz = ctx.sampleRate / an.fftSize;
  }

  private detach(): void {
    if (this.stream) {
      this.stream.getTracks().forEach(function (t) { t.stop(); });
    }
    this.stream = null;
    this.analyser = null;
    this.spec = null;
  }

  /** Call on any user gesture: resumes a suspended context, retries the mic. */
  poke(): void {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(function () { /* */ });
    if (this.state !== 'live') this.start();
  }

  /** Run every few seconds: keeps the mic alive through long sets. */
  watchdog(): void {
    const now = performance.now() / 1000;
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(function () { /* */ });
    const live = this.stream && this.stream.getAudioTracks().some(function (t) { return t.readyState === 'live'; });
    if (!live && this.state !== 'denied' && now - this.lastStartAttempt > 5) {
      this.start();
    }
    // A live track delivering pure digital silence for a long time usually
    // means the input device changed under us; re-open it occasionally.
    if (live && this.silentSince > 0 && now - this.silentSince > 30 && now - this.lastStartAttempt > 60) {
      this.start();
    }
  }

  update(time: number, dt: number): AudioFrame {
    const f = this.frame;
    if (this.startTime < 0) this.startTime = time;
    f.time = time;
    f.dt = dt;
    f.onBeat = f.onBar = f.onPhrase = f.onDrop = f.onBreakdown = false;

    let bass = 0, mid = 0, high = 0, level = 0, odf = 0, bf = 0;
    let signal = false;

    if (this.analyser && this.spec && this.prevSpec) {
      const spec = this.spec;
      const prev = this.prevSpec;
      this.analyser.getFloatFrequencyData(spec as Float32Array<ArrayBuffer>);
      const hz = this.binHz;
      const b0 = Math.max(1, Math.round(30 / hz));
      const b1 = Math.max(b0 + 1, Math.round(150 / hz));
      const m1 = Math.round(2000 / hz);
      const h1 = Math.min(spec.length - 1, Math.round(11000 / hz));
      let bassFlux = 0, fullFlux = 0, maxDb = -200;
      for (let i = 1; i <= h1; i++) {
        let db = spec[i];
        if (!(db > -100)) db = -100; // also catches -Infinity / NaN
        if (db > maxDb) maxDb = db;
        const p = Math.pow(10, db / 10);
        const d = db - prev[i];
        prev[i] = db;
        if (i >= b0 && i <= b1) { bass += p; if (d > 0) bassFlux += d; }
        else if (i <= m1) mid += p;
        else high += p;
        if (d > 0) fullFlux += d;
        level += p;
      }
      bass /= (b1 - b0 + 1);
      mid /= Math.max(1, m1 - b1);
      high /= Math.max(1, h1 - m1);
      level /= h1;
      bassFlux /= (b1 - b0 + 1);
      fullFlux /= h1;
      odf = bassFlux + 0.6 * fullFlux;
      bf = bassFlux;
      signal = maxDb > -85;
      if (!signal) { if (this.silentSince === 0) this.silentSince = time; }
      else this.silentSince = 0;
    }
    f.micState = this.state;
    f.hasSignal = signal;

    // ---- Onset detection: adaptive threshold on the onset function ----
    const aOdf = ema(dt, 1.2);
    this.odfMean += aOdf * (odf - this.odfMean);
    const dv = odf - this.odfMean;
    this.odfVar += aOdf * (dv * dv - this.odfVar);
    const thresh = this.odfMean + 1.4 * Math.sqrt(this.odfVar) + 0.4;
    // Peak picking on the previous sample (one frame of latency)
    const p = this.odfPrev;
    // A kick is an onset that is also a clear jump in the bass band
    this.bfMean += aOdf * (bf - this.bfMean);
    const db = bf - this.bfMean;
    this.bfVar += aOdf * (db * db - this.bfVar);
    if (signal && p > thresh && p >= odf && p > this.odfPrev2 && time - this.lastOnset > 0.2) {
      this.onOnset(time - dt, (p - this.odfMean) / (Math.sqrt(this.odfVar) + 1e-6));
      if (Math.max(this.bfPrev, bf) > this.bfMean + 1.0 * Math.sqrt(this.bfVar) + 1.0) {
        this.lastKick = time;
        this.kickTimes.push(time);
      }
    }
    while (this.kickTimes.length && time - this.kickTimes[0] > 2.5) this.kickTimes.shift();
    this.bfPrev = bf;
    this.odfPrev2 = this.odfPrev;
    this.odfPrev = odf;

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
    f.bpm = this.bpm;
    f.locked = this.confidence > 0.12 && time - this.lastMatchedOnset < 4;
    f.confidence = this.confidence;
    f.beat = Math.exp(-f.beatPhase * 5.0);
    this.kickEnv *= Math.exp(-dt * 9);
    f.kick = this.kickEnv;

    // ---- Levels, normalized against a slowly adapting room reference ----
    this.bassFast += ema(dt, 0.25) * (bass - this.bassFast);
    this.bassMid += ema(dt, 1.5) * (bass - this.bassMid);
    this.midMid += ema(dt, 0.3) * (mid - this.midMid);
    this.highMid += ema(dt, 0.2) * (high - this.highMid);
    this.levelMid += ema(dt, 0.5) * (level - this.levelMid);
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
        // The drop lands on a downbeat: start a new phrase here
        this.beatPos = Math.round(this.beatPos);
        this.lastBeatInt = Math.floor(this.beatPos);
        this.phraseOrigin = this.lastBeatInt;
        f.onBeat = f.onBar = f.onPhrase = true;
        f.beatPhase = 0; f.beat = 1; f.beatIndex = 0; f.beatInBar = 0; f.barPhase = 0;
      }
    }
    f.breakdown = this.inBreakdown && this.state === 'live';
    this.dropEnv *= Math.exp(-dt / 0.7);
    f.dropFlash = this.dropEnv;

    // Intensity: 0.15 in breakdowns / silence, ~1 when the floor is going
    let target: number;
    if (this.state !== 'live') target = 0.65; // no mic: keep a lively default
    else if (!signal) target = 0.25;
    else if (this.inBreakdown) target = 0.18;
    else target = Math.max(0.15, Math.min(1.1, 0.25 + 0.85 * Math.min(1.2, ratio)));
    this.intensity += ema(dt, target > this.intensity ? 0.3 : 1.5) * (target - this.intensity);
    f.intensity = this.intensity;
    return f;
  }

  private onOnset(t: number, strength: number): void {
    this.lastOnset = t;
    this.kickEnv = 1;
    const w = Math.min(4, Math.max(0.5, strength));
    this.onsetTimes.push(t);
    this.onsetStrengths.push(w);
    while (this.onsetTimes.length > 0 && t - this.onsetTimes[0] > 10) {
      this.onsetTimes.shift();
      this.onsetStrengths.shift();
    }
    // Phase error of this onset relative to the beat clock
    const e = this.beatPos - Math.round(this.beatPos); // -0.5..0.5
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
    const h = this.hist;
    h.fill(0);
    let total = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n && j < i + 10; j++) {
        const d = ts[j] - ts[i];
        if (d < 0.18 || d > 3) continue;
        let bpm = 60 / d;
        // Fold into the target range
        while (bpm < MIN_BPM) bpm *= 2;
        while (bpm >= MAX_BPM) bpm /= 2;
        const age = now - ts[j];
        const w = ws[i] * ws[j] * Math.exp(-age / 6) / (j - i);
        const k = (bpm - MIN_BPM) * 2;
        const k0 = Math.floor(k);
        // Spread over neighbouring bins (±1.5 BPM)
        for (let o = -3; o <= 3; o++) {
          const idx = k0 + o;
          if (idx < 0 || idx >= h.length) continue;
          const dd = (idx - k) / 2;
          const g = w * Math.exp(-dd * dd / 0.8);
          h[idx] += g;
          total += g;
        }
      }
    }
    if (total <= 0) return;
    let best = 0, bestV = 0;
    for (let i = 0; i < h.length; i++) if (h[i] > bestV) { bestV = h[i]; best = i; }
    // Sub-bin refine (parabolic)
    let off = 0;
    if (best > 0 && best < h.length - 1) {
      const a = h[best - 1], b = h[best], c = h[best + 1];
      const den = a - 2 * b + c;
      if (den !== 0) off = 0.5 * (a - c) / den;
    }
    const est = MIN_BPM + (best + off) / 2;
    const conf = bestV / total * 7; // ~0..1
    this.confidence += 0.3 * (Math.min(1, conf) - this.confidence);

    if (Math.abs(est - this.bpm) / this.bpm < 0.03) {
      this.bpm += 0.25 * (est - this.bpm);
      this.candidateHits = 0;
    } else if (Math.abs(est - this.candidate) / this.candidate < 0.03) {
      this.candidateHits++;
      if (this.candidateHits >= 3 && conf > 0.1) {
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
