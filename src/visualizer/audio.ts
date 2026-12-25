// Microphone analysis for the live visualizer: onset (kick) detection,
// BPM estimation, a beat clock that keeps time through gaps, and
// breakdown / drop detection. Designed to run unattended for hours:
// it reconnects the mic if it drops and free-runs when there is no input.
// What it says about its input comes from samples actually arriving.

import { BuildEar } from './build-ear';
import { RoomPulse } from './room';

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
  build: number;       // 0 outside a build (the way up from a breakdown to its drop); through one it only rises, towards 1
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
  onBuild: boolean;    // a build starts (build leaves 0)
  // The kick that ended a breakdown was a lone hit: back in the breakdown. The engine always sets it;
  // a frame built elsewhere (a scene's or a test's) may leave it out: absent means no call-off
  onFalseReturn?: boolean;
}

const MIN_BPM = 85;
const MAX_BPM = 170;
const DEFAULT_BPM = 124;
const HOP = 512;            // samples per analysis hop at 44.1 and 48 kHz (11.6 and 10.7 ms)
const QUEUE_BLOCKS = 512;   // ~5s of hops
const SPANS = [1, 2, 0.5, 4, 3];
const SPAN_W = [1, 0.8, 0.5, 0.6, 0.5];
// A return from a breakdown stands when another kick follows its first within
// this many beats (two bars: four on the floor, half time and broken beats
// alike); a first kick with none after it was a lone hit and is called off.
const PROOF_BEATS = 8;
// A kick's bass (PR 77's class 1, a breakdown carried by snares or claps): at its onset it stands out of the
// room's bass level at least KICK_OVER_MIDS as far as its mids stand out of theirs, or it reaches KICK_BASS
// of the room's bass level within KICK_WAIT s of its click. Bass and mids each against their own room level:
// a turn of the master moves neither the share nor, for minutes, the room level
export const KICK_OVER_MIDS = 0.4;
export const KICK_BASS = 0.4;
export const KICK_WAIT = 0.15;
// After a return that was called off, every return for this long waits for
// its proof inside the breakdown (no flash, no cut until a second kick): a
// wrong return costs the audience one flash, never a storm.
const DOUBT_SEC = 20;
// The beat's own kick (a kick beat), read once a beat on the beat clock for the state (rest, return, proof),
// never for the kick effects. A kick whose bass peaks well after its click (70 to 100 ms, as on tech trance)
// has too little bass in its onset's own hop for the kick test in block(); read over its beat it is whole.
// Windows in beats from the clock's beat: the bass band's lowest level in PRE, its highest in WIN.
export const KB_PRE0 = -0.40, KB_PRE1 = 0.05;
export const KB_WIN0 = -0.05, KB_WIN1 = 0.40;
export const KB_RISE = 8;     // dB from the lowest level before the peak to the peak
export const KB_STANDS = 1;   // dB: the peak over the bass band's highest level in the KB_GAP0 beat before WIN
export const KB_GAP0 = -0.2;  // beat: where that stretch begins (the bass just before the beat, not the last beat's tail)
export const KB_LEVEL = 1.0;  // the highest level against the room's loud bass level (bassRef)
export const KB_CLICK = 3;    // dB: the mids' and highs' largest jump within KB_CLICKW beat of the beat
export const KB_CLICKW = 0.15;
export const KB_EDGE = 0.05;  // the peak lies this far (beat) before WIN closes: a peak, not a ramp
export const KB_PLACE = 40;   // ms: each peak at the place in its beat of the one before (a flat bass top's wanders)
export const KB_RUN = 3;      // the third steady kick beat in a row counts
// A peak this far over the room's loud bass level stands from KB_LOUD_STANDS dB: a kick over a full-level rolling
// bass stands only 0 to 1 dB over the bass before it
export const KB_LOUD = 1.6;
export const KB_LOUD_STANDS = -1;
// The kick beats are read in lanes, beats from the clock's beat: on the beat and on the offbeat. In a groove whose
// offbeat (hats, an offbeat bass) outweighs a kick that makes no jump under a full bass, the clock locks onto the
// offbeat, and the beat's own kick lies half a beat from the clock's beat
export const KB_LANES = [0, 0.5];
// A lane off the clock's beat reads its peak against this much of the room's loud bass level: a rolling or offbeat
// bass with no kick peaks at 1.1 to 1.4 of it, a groove's kick read on the offbeat at 2 or more
export const KB_LANE_ROOM = 1.6;
// Beats after a kick beat its run proved: a single kick beat (on any lane) counts for this long, within the groove
// that run was in (a breakdown's start and a lane's skipped beat end it, as a seam does)
export const KB_HOLD = 8;
// In a reverberant room (room.ts) this many beats in a row of a full bass that swells with the beat count as kick beats
export const KB_ROOM = 3;
const HEAR_SEC = 1;  // no hop for this long: nothing is heard, whatever the last hop said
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

/**
 * The count towards a breakdown, from this frame's facts: when the kick fell away (kept from `prev`,
 * or now), or -1 for none. The one place lowSince is decided, once a frame, after the return's
 * verdict; its truth table is test/low-since.test.ts. It counts only while something is heard, no
 * return waits for its proof, the show is not in a breakdown already, and the kick is gone: silence,
 * no kick for 3.5 beats (kickless), or the sustained bass fallen away (quiet: under 0.22 of the
 * room's loud level) with no kicks going on (three in 2.5 s: kicking), so a turn of the master or
 * the room during steady kicks is not a breakdown. Anything else ends the count, whatever the level:
 * steady kicks at any level are the drums. A breakdown keeps its own start (breakSince).
 */
export function lowNext(prev: number, time: number, hearing: boolean, waiting: boolean, inBreakdown: boolean,
  signal: boolean, kickless: boolean, quiet: boolean, kicking: boolean): number {
  if (!hearing || waiting || inBreakdown) return -1;
  if (signal && !kickless && (!quiet || kicking)) return -1;
  return prev >= 0 ? prev : time;
}

/**
 * How a return waiting for its proof ends this frame, from the frame's facts; null while it waits on.
 * Nothing heard: lost, no verdict. Another kick with the full bass a return has (a signal, the bass over
 * 0.55 of the room's loud level, in the kick's quarter second): proven, the drums are back. Two bars and
 * none: called off, a lone hit. A thump, a snare or anything else heard as a kick without the full bass
 * proves nothing, as in the doubt window. Its truth table: test/proof-window.test.ts.
 */
export function returnVerdict(hearing: boolean, newKick: boolean, fullBass: boolean, expired: boolean): 'lost' | 'proven' | 'called off' | null {
  if (!hearing) return 'lost';
  if (newKick && fullBass) return 'proven';
  if (expired) return 'called off';
  return null;
}

/**
 * A kick test's kick and a kick beat this close (s) are one kick: 0.2 s, or at slow tempos the latest
 * place a kick beat's peak may lie in its beat (KB_WIN1 - KB_EDGE: 247 ms at 85 BPM).
 */
export function sameKickSec(bpm: number): number {
  return Math.max(0.2, (KB_WIN1 - KB_EDGE) * 60 / bpm);
}

/**
 * One beat read on a lane of the beat clock, and the run of kick beats it makes (0: not a kick beat). A
 * kick beat: the bass band rose at least KB_RISE dB into its peak from its lowest level before it
 * (`rise`), the peak stands KB_STANDS dB over the bass in the KB_GAP0 beat before WIN (`stands`: a level
 * the bass already had before it fell is no rise; a kick is its beat's loudest bass), or KB_LOUD_STANDS
 * dB at KB_LOUD of the room's loud level, the peak reached the loud level its lane reads against
 * (`overRoom`, the peak's energy over bassRef, and over KB_LANE_ROOM off the clock's beat), the mids
 * and highs jumped at least KB_CLICK dB near the beat (`click`), and the peak lies at `place` ms from
 * the beat, at least KB_EDGE beat before the window closes. It extends the run when the beat before was
 * one too, its peak within KB_PLACE ms of the same place (`lastPlace`); the engine counts it from KB_RUN
 * in a row, or alone within KB_HOLD beats of a kick beat a run proved. Its truth table:
 * test/kick-beat.test.ts; the lanes, the gap and the hold: test/kick-lanes.test.ts.
 */
export function kickBeat(run: number, lastPlace: number, rise: number, stands: number, overRoom: number, click: number, place: number, bpm: number): number {
  const peaked = place * bpm / 60000 <= KB_WIN1 - KB_EDGE;
  const standsAt = overRoom >= KB_LOUD ? KB_LOUD_STANDS : KB_STANDS;
  if (!peaked || rise < KB_RISE || stands < standsAt || overRoom < KB_LEVEL || click < KB_CLICK) return 0;
  return run > 0 && Math.abs(place - lastPlace) <= KB_PLACE ? run + 1 : 1;
}

/** One lane of the kick-beat reading: the clock's beats `shift` beat on, and what it read of the beat being read. */
interface KbLane {
  shift: number;
  beat: number;      // the lane's beat being read
  done: boolean;     // that beat is judged
  min: number;       // the bass band's lowest level (dB) in PRE
  max: number;       // its highest in WIN
  maxE: number;      // the energy there
  maxT: number;      // when
  place: number;     // where in the beat (ms)
  rise: number;      // the rise into that peak from the lowest level before it in PRE (dB)
  gap: number;       // the bass band's highest level (dB) from KB_GAP0 to WIN
  click: number;     // the mids' and highs' largest jump near the beat (dB)
  run: number;       // kick beats in a row, each peak at the place of the one before
  lastPlace: number; // the place on the beat before
}

function kbLane(shift: number): KbLane {
  return {
    shift: shift, beat: -1e9, done: true, min: Infinity, max: -Infinity, maxE: 0, maxT: 0, place: 0, rise: -Infinity,
    gap: -Infinity, click: 0, run: 0, lastPlace: 0,
  };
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
  private wasHearing = false; // on the last frame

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
  private ebPrev = 0;        // the previous hop's bass and mid energy (the onset's own hop, judged one hop later)
  private emPrev = 0;
  private kickWait = -1;     // a jump in the bass band waiting up to KICK_WAIT for a kick's bass (-1: none)
  private lastKick = -1e9;
  private kickTimes: number[] = [];
  // Kick beats (the state's reading on the beat clock, in lanes)
  private lanes: KbLane[] = KB_LANES.map(kbLane);
  private kbProvenAt = -1e9;  // the last kick beat counted by its run (its bass peak's time)
  private beatKick = -1e9;    // the last kick beat counted (its bass peak's time)
  private beatHeardAt = -1e9; // when the state heard it (its beat judged)
  private beatKickTimes: number[] = [];
  private pulse = new RoomPulse(); // the kick in a reverberant room, where none stands out,
  private roomBeats = 0;           // and the beats in a row it was in
  private mic = '';                // the microphone it is heard with, by name ('': a source the page made)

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
  private lowSince = -1;     // when the kick fell away: the count towards a breakdown, decided by lowNext alone (-1: none)
  private inBreakdown = true; // until the first kicks arrive
  private breakSince = 0;    // when the low the breakdown came from began (0: the opening's, which never flashes)
  private lastDrop = -1e9;
  private backKick = -1;     // the kick that opened a return, until another kick proves it (-1: none pending)
  private backBreakSince = -1; // the breakdown's breakSince, put back if that return is called off
  private backLastDrop = -1e9; // lastDrop before that return's flash, put back if it is called off
  private waitKick = -1;     // in doubt: the first kick of a return that waits for its proof (-1: none)
  private lastWrong = -1e9;  // when a return was last called off
  private dropEnv = 0;
  private startTime = -1;

  // The build: it reads what the detector measures and decides, and nothing here reads it back
  private ear = new BuildEar();
  private room = { bassRef: 0, midRef: 0, highRef: 0 };

  state: AudioFrame['micState'] = 'off';

  readonly frame: AudioFrame = {
    time: 0, dt: 0, bpm: DEFAULT_BPM, beatPos: 0, beatPhase: 0, beatIndex: 0,
    beatInBar: 0, barPhase: 0, beat: 0, kick: 0, bass: 0, mid: 0, high: 0,
    level: 0, intensity: 0.6, dropFlash: 0, build: 0, micState: 'off', hasSignal: false,
    locked: false, confidence: 0, breakdown: false, onBeat: false, onKick: false, onBar: false,
    onPhrase: false, onDrop: false, onBreakdown: false, onBuild: false, onFalseReturn: false,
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
    // Another microphone may hear another room; the same one, back on a new stream, hears the one it did
    const mic = inp.stream ? inp.stream.getAudioTracks()[0].label : '';
    if (mic !== this.mic) this.pulse = new RoomPulse();
    this.mic = mic;
    this.soundBroke();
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
    if (!hearing && this.wasHearing) this.soundBroke();
    this.wasHearing = hearing;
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
      this.soundBroke();
    }
    // Time-stamp hops by the audio sample clock, not by when the frame
    // happened to run: the newest hop ended "now" at the latest, so the
    // smallest offset seen is the true one (it may drift up slowly).
    // Only measured while hops are arriving; a gap (context suspended,
    // not started yet) throws the old offset away.
    if (n > 0) {
      const cand = time - this.produced * this.hop;
      // A gap (no frame drawn for a while: a hidden tab, a long hitch; hops thrown away above) is a seam:
      // the beat reading starts over on the clock the hops now get
      // and where the sample clock jumped, sound is missing that no frame saw missing (the main thread stalled)
      const jumped = !(Math.abs(cand - this.clockOffset) < 0.5);
      if (jumped) this.soundBroke();
      if (jumped || time - this.drainedAt > 0.25) { this.clockOffset = cand; this.kbOver(); }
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
    while (this.beatKickTimes.length && time - this.beatKickTimes[0] > 2.5) this.beatKickTimes.shift();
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
    const beatSec = 60 / this.bpm;
    // The state hears a kick when the kick test does or a kick beat counts. Every reader of 'is the kick
    // in' reads this one answer (heard, kicks, fresh, fullBassHeard): resting, the breakdown's start, its
    // exit, a return's proof and the doubt window's proof. The kick test's own kick (lastKick, fullBass)
    // is read only where the click's instant is what is needed: the kick effects (onOnset), which kick a
    // return's first is (backKick, waitKick: their proofs read the one answer), whether a breakdown is left
    // on a click or on kick beats alone, and the drop's flash and downbeat (on the click)
    const heard = Math.max(this.lastKick, this.beatKick);
    const kickless = time - heard > Math.max(1.6, beatSec * 3.5);
    const same = sameKickSec(this.bpm);
    let kicks = this.kickTimes.length;
    for (const b of this.beatKickTimes) if (!this.kickTimes.some(function (k) { return Math.abs(k - b) < same; })) kicks++;
    const kicking = kicks >= 3;
    const proofSec = PROOF_BEATS * beatSec;
    // A kick heard in the last quarter second (a kick beat from when its beat was read): the drop below
    // can end a breakdown on it, so none begins on it; with the full bass a return has, it proves a
    // return. A drop opens on the kick test's own kick.
    const fresh = time - this.lastKick < 0.25 || time - this.beatHeardAt < 0.25;
    const fullBass = signal && fastRatio > 0.55 && time - this.lastKick < 0.25;
    const fullBassHeard = signal && fastRatio > 0.55 && fresh;
    // Nothing arrives: no breakdown, and a doubtful first kick is forgotten
    if (!hearing) {
      this.inBreakdown = false;
      this.waitKick = -1;
      this.kickWait = -1;
    }
    // A return waiting for its proof: another kick with the full bass within two bars and it stands; none,
    // and it was a lone hit; nothing heard, no verdict
    if (this.backKick >= 0) {
      const verdict = returnVerdict(hearing, heard !== this.backKick, fullBassHeard, time - this.backKick > proofSec);
      if (verdict) this.endReturn(verdict, time, f);
    }
    // In doubt a first kick waits two bars for its second inside the breakdown, then is forgotten
    if (this.waitKick >= 0 && time - this.waitKick > proofSec) this.waitKick = -1;
    // The count towards a breakdown: the kick drum gone, either the bass fell away, or there is still
    // sub-bass but nothing is hitting in it (pads, sustained notes)
    this.lowSince = lowNext(this.lowSince, time, hearing, this.backKick >= 0, this.inBreakdown, signal, kickless, ratio < 0.22, kicking);
    if (this.lowSince >= 0 && !fresh && time - this.lowSince > 3 && warm) {
      this.inBreakdown = true;
      this.kbProvenAt = -1e9;
      this.breakSince = this.lowSince;
      f.onBreakdown = true;
    }
    // Leaving a breakdown reads the one answer too: a kick heard with the full bass. On the kick test's
    // kick a return opens as ever (the drop and its flash on the click): it stands when another kick
    // follows within two bars, and soon after a return that was called off it waits inside the breakdown
    // for that second kick, by either reading. On a counted kick beat alone (the kick test heard no kick
    // back: a kick whose bass comes late) the breakdown is left at once, proven already by its run of
    // KB_RUN steady kicks (or KB_ROOM beats of a room's pulse), without a flash (a flash marks a kick the kick test heard) and with the phrase
    // left as the clock has it, as a breakdown left without a flash always is
    const proven = this.waitKick >= 0 && heard !== this.waitKick && fullBassHeard;
    if (this.inBreakdown && fullBassHeard) {
      // A first kick that began to wait waits on, also when the doubt runs out in its quarter second
      const doubt = time - this.lastWrong < DOUBT_SEC;
      const waiting = this.waitKick >= 0;
      if (!fullBass && !proven) {
        this.waitKick = -1;
        this.inBreakdown = false;
      } else if ((doubt || waiting) && !proven) {
        if (this.waitKick < 0) this.waitKick = this.lastKick; // the click's instant: the return's first kick
      } else {
        const long = this.breakSince > 0 && time - this.breakSince > 6;
        const first = this.waitKick;
        if (!proven) { // the first kick back (the click's instant): it stands when another kick follows within two bars
          this.backKick = this.lastKick;
          this.backBreakSince = this.breakSince;
          this.backLastDrop = this.lastDrop;
        }
        this.waitKick = -1;
        this.inBreakdown = false;
        if (long && time - this.lastDrop > 20) {
          this.lastDrop = time;
          f.onDrop = true;
          this.dropEnv = 1;
          // On a click: the first kick back, or a proof that IS the kick test's kick (the latest kick heard; a
          // kick beat counts only beyond the same-kick window after the kick test's last kick, so a proof by
          // a kick beat is never this branch, whatever kick of the kick test's is still fresh)
          if (fullBass && (!proven || heard === this.lastKick)) {
            // On the kick test's kick (the click's instant) the drop lands on a downbeat: the clock moves
            // onto it and this frame starts a beat, a bar and a phrase (published below); the beat reading
            // starts over
            this.beatPos = Math.round(this.beatPos);
            this.phraseOrigin = this.beatPos;
            this.lastBeatInt = this.beatPos - 1;
            this.kbOver();
          } else {
            // A proof in doubt by a kick beat, read 0.4 beat after its beat: the clock stays on the kicks
            // and its beats are published already; the phrase starts on the waiting first kick's beat
            this.phraseOrigin = Math.round(this.beatPos - (time - first) * this.bpm / 60);
          }
        }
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
    this.ear.frame(dt * this.bpm / 60, this.inBreakdown);
    f.build = this.ear.value;
    f.onBuild = this.ear.started;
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

  /**
   * The return waiting for its proof ends one of three ways, and everything the wait armed or saved is
   * settled on each. Proven (another kick came): it stands, its flash spent the drop. Called off (none
   * within two bars): a lone hit; back into the breakdown as it was, the drop not spent, and returns
   * wait for their proof for DOUBT_SEC. Lost (nothing arrives): no verdict, the drop not spent. The
   * count towards a breakdown is lowNext's, after this, on each.
   */
  private endReturn(how: 'proven' | 'called off' | 'lost', time: number, f: AudioFrame): void {
    if (how === 'called off') {
      this.inBreakdown = true;
      this.kbProvenAt = -1e9;
      this.breakSince = this.backBreakSince;
      this.lastWrong = time;
      f.onFalseReturn = true;
    }
    if (how !== 'proven') this.lastDrop = this.backLastDrop;
    this.backKick = -1;
    this.backBreakSince = -1;
    this.backLastDrop = -1e9;
  }

  /** The kick test hears a kick at t (its click's hop): the one place lastKick and kickTimes take one. */
  private hearKick(t: number): void {
    this.kickWait = -1;
    this.lastKick = t;
    this.kickTimes.push(t);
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
    // A jump waiting for a kick's bass: heard (at its own time, the click's) once the bass reaches KICK_BASS
    // of the room's level, or nothing once KICK_WAIT has passed (a kick whose sub peaks after its click)
    if (this.kickWait >= 0) {
      if (t < this.kickWait || t - this.kickWait > KICK_WAIT) this.kickWait = -1;
      else if (eB >= KICK_BASS * this.bassRef) this.hearKick(this.kickWait);
    }
    if (this.signal && p > thresh && p >= odf && p > this.odfPrev2 && t - this.lastOnset > 0.1) {
      // A kick is an onset that is also a clear jump in the bass band (the kick effects fire on that), whose
      // bass is a kick's: at its onset (that hop or the next) it stands out of the room's bass level at least
      // KICK_OVER_MIDS as far as its mids stand out of theirs, or it reaches KICK_BASS of the room's bass
      // level, then or within KICK_WAIT. A snare's or a clap's body and a DJ's bass-killed kick jump in the
      // bass band too, but their bass stays the breakdown's under the mids of a hit (PR 77's class 1)
      const jump = Math.max(this.bfPrev, fB) > this.bfMean + 1.5 * Math.sqrt(this.bfVar) + 4.0;
      this.onOnset(t - dt, now, (p - this.odfMean) / (Math.sqrt(this.odfVar) + 1e-6), jump);
      if (jump) {
        const rB = Math.max(this.ebPrev, eB) / this.bassRef;
        const rM = Math.max(this.emPrev, eM) / this.midRef;
        if (rB >= KICK_BASS || rB >= KICK_OVER_MIDS * rM) this.hearKick(t);
        else this.kickWait = t;
      }
    }
    this.pulse.hop(dt, eB, eH, this.bassMid / this.bassRef);
    this.readBeat(t, now, eB, dB, fM + fH);
    this.room.bassRef = this.bassRef;
    this.room.midRef = this.midRef;
    this.room.highRef = this.highRef;
    this.ear.hop(dt, eB, eM, eH, fM, fH, this.room);
    this.bfPrev = fB;
    this.ebPrev = eB;
    this.emPrev = eM;
    this.odfPrev2 = this.odfPrev;
    this.odfPrev = odf;

    this.bassFast += ema(dt, 0.25) * (eB - this.bassFast);
    this.bassMid += ema(dt, 1.5) * (eB - this.bassMid);
    this.midMid += ema(dt, 0.3) * (eM - this.midMid);
    this.highMid += ema(dt, 0.2) * (eH - this.highMid);
    this.levelMid += ema(dt, 0.5) * (eB + eM + eH - this.levelMid);
  }

  /**
   * Reads the beat clock's beats for kick beats, one hop at a time, on the clock projected to the hop's
   * time as an onset's phase is, on each lane (the clock's beats `shift` beat on): the lowest bass level
   * in PRE and the highest in WIN of the lane's beat nearest the hop, the rise into that peak from the
   * lowest level before it, the highest level from KB_GAP0 to WIN, and the mids' and highs' largest jump
   * near it; judged once WIN closes or the lane's next beat begins. A beat is read only from the beat
   * before it: when beats were skipped the reading starts over, and a clock that steps back across a
   * beat's edge does not end the beat being read.
   */
  private readBeat(t: number, now: number, eB: number, dB: number, click: number): void {
    const at = this.beatPos + (this.frameDt - (now - t)) * this.bpm / 60;
    for (const L of this.lanes) {
      const pos = at - L.shift;
      const n = Math.round(pos);
      const off = pos - n;
      if (n !== L.beat) {
        if (n < L.beat) continue;
        if (n === L.beat + 1) { if (!L.done) this.judgeBeat(L, t); }
        else { this.laneOver(L); this.kbProvenAt = -1e9; }
        L.beat = n;
        L.min = Infinity;
        L.max = -Infinity;
        L.rise = -Infinity;
        L.click = 0;
        L.done = false;
      }
      if (L.done) continue;
      if (off >= KB_GAP0 && off < KB_WIN0 && dB > L.gap) L.gap = dB;
      if (off >= KB_PRE0 && off < KB_PRE1 && dB < L.min) L.min = dB;
      if (Math.abs(off) <= KB_CLICKW && click > L.click) L.click = click;
      if (off >= KB_WIN0 && dB > L.max) {
        L.max = dB;
        // From the lowest level before the peak (PRE and WIN overlap): a fall across the beat is no rise
        L.rise = dB - L.min;
        L.maxE = eB;
        L.maxT = t;
        L.place = Math.round(off * 60000 / this.bpm);
      }
      if (off >= KB_WIN1) this.judgeBeat(L, t);
    }
  }

  /**
   * A beat read on a lane (at hop time t): its run of kick beats, and a kick beat the state hears from KB_RUN
   * in a row, or alone within KB_HOLD beats of the last kick beat counted by its run (a flat bass top or a
   * fill breaks a run that the groove goes on through); in a reverberant room, where no kick stands out, every
   * beat from KB_ROOM in a row of the bass's pulse (room.ts).
   */
  private judgeBeat(L: KbLane, t: number): void {
    L.done = true;
    // Off the clock's beat the peak is read against KB_LANE_ROOM of the room's loud level
    const overRoom = L.maxE / this.bassRef / (L.shift === 0 ? 1 : KB_LANE_ROOM);
    L.run = kickBeat(L.run, L.lastPlace, L.rise, L.max - L.gap, overRoom, L.click, L.place, this.bpm);
    L.gap = -Infinity;
    L.lastPlace = L.place;
    const proven = L.run >= KB_RUN;
    if (L.shift === 0) this.roomBeats = this.pulse.kick ? this.roomBeats + 1 : 0;
    const inRoom = L.shift === 0 && this.roomBeats >= KB_ROOM;
    if (!proven && !inRoom && !(L.run >= 1 && L.maxT - this.kbProvenAt <= KB_HOLD * 60 / this.bpm)) return;
    // A kick the kick test heard, or a kick beat another lane counted, this close is that kick, not a second one
    const same = sameKickSec(this.bpm);
    if (this.lastKick > L.maxT - same || this.beatKick > L.maxT - same) return;
    if (proven) this.kbProvenAt = L.maxT;
    this.beatKick = L.maxT;
    this.beatKickTimes.push(L.maxT);
    this.beatHeardAt = t;
  }

  /** A lane's seam: the beat it reads is dropped unjudged and its run of kick beats starts over. */
  private laneOver(L: KbLane): void {
    L.beat = -1e9;
    L.done = true;
    L.run = 0;
    L.gap = -Infinity;
  }

  /**
   * The sound broke off (nothing arrives any more, hops thrown away after a long stall, a new input): every listener
   * that remembers what it heard starts anew on what it hears next.
   */
  private soundBroke(): void {
    this.kbOver();
    this.ear = new BuildEar();
    this.pulse.broke();
    this.roomBeats = 0;
  }

  /**
   * A seam (the sound broke off, no frame for a while, the clock moved onto a drop's downbeat): on every lane the beat
   * being read is dropped unjudged and the run of kick beats starts over, and no single kick beat counts
   * until a run proves one again.
   */
  private kbOver(): void {
    for (const L of this.lanes) this.laneOver(L);
    this.kbProvenAt = -1e9;
  }

  /**
   * Every onset feeds the tempo and the beat clock's phase; only a kick fires the kick effects
   * (kick, onKick), so hats, snares and a lead never burst the picture as if they were the kick.
   */
  private onOnset(t: number, now: number, strength: number, kick: boolean): void {
    this.lastOnset = t;
    const w = Math.min(4, Math.max(0.5, strength));
    this.onsetTimes.push(t);
    this.onsetStrengths.push(w);
    while (this.onsetTimes.length > 0 && t - this.onsetTimes[0] > 10) {
      this.onsetTimes.shift();
      this.onsetStrengths.shift();
    }
    if (kick) {
      this.kickEnv = 1;
      this.frame.onKick = true;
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
