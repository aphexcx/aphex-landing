// A made-up booth for the tests of the decks in the page: decks that say what the deck bridge would say, two clocks (the
// page's and the helper's), a microphone that hears a plain 120 BPM, and a director that only writes down what it is told.
import { AudioFrame } from '../src/visualizer/audio';
import { Decks, Lead, Show } from '../src/visualizer/story/decks';
import { buildMap, storyAt, TrackAnalysis } from '../src/visualizer/story/map';
import { madeUp } from '../src/visualizer/story/made-up';

export const TRACK = madeUp().analysis;
export const MAP = buildMap(TRACK);
/** The same music under another name. */
export function track(name: string): TrackAnalysis { return Object.assign({}, TRACK, { id: name + '|nobody|167', title: name }); }

export function heard(time: number, dt: number, beatPos: number): AudioFrame {
  const k = Math.floor(beatPos);
  return {
    time, dt, bpm: 120, beatPos, beatPhase: beatPos - k, beatIndex: k, beatInBar: k % 4, barPhase: (beatPos % 4) / 4,
    beat: 0, kick: 0, bass: 0, mid: 0, high: 0, level: 0, intensity: 0.65, dropFlash: 0, build: 0, micState: 'off',
    hasSignal: false, locked: false, confidence: 0, breakdown: false,
    onBeat: Math.floor(beatPos - dt * 2) < k, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false, onBuild: false, onFalseReturn: false,
  };
}

/** `from`: when its first position goes out (0: at once). */
export interface Play { ref: string; analysis: TrackAnalysis | null; ms: number; pitch: number; playing: boolean; onAir: boolean | null; master: boolean; from: number }

/** A booth, a page and their two clocks. */
export class Booth {
  t = 0;
  /** The helper's clock runs from somewhere else. */
  helper = 4321;
  alive = true;
  decks = new Decks(() => this.t);
  on: { [n: number]: Play } = {};
  scene = 'first';
  others = ['x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7', 'x8'];
  calls: { to: string | null; t: number; beat: number; before: string; scene: string; drop: boolean }[] = [];
  lead: Lead | null = null;
  a: AudioFrame = heard(0, 1 / 60, 0);
  /** What the microphone hears besides (a breakdown, a drop): written into every frame before the decks see it. */
  ear: Partial<AudioFrame> = {};
  frames: { t: number; lead: Lead | null; a: AudioFrame }[] = [];
  private said = -1;
  show: Show & { booth?: Booth; keyed: boolean } = {
    keyed: false,
    booth: this as Booth,
    scenes: ['first', 'horizon', 'sign', 'blackhole'].map(function (name) { return { name }; }),
    get cur() { return { scene: { name: this.booth!.scene } }; },
    handOver(to: string | null, a: AudioFrame, drop = false) {
      const b = this.booth!, before = b.scene;
      b.scene = to || b.others.shift() || before + '+';
      b.calls.push({ to, t: b.t, beat: a.beatPos, before, scene: b.scene, drop });
    },
  };

  constructor(pairing: { [id: string]: string } = {}) { this.decks.setLocal(pairing, []); }

  load(n: number, analysis: TrackAnalysis | null, more: Partial<Play> = {}): void {
    this.puts(n, analysis, more);
    this.tells(n, analysis);
    this.say();
  }
  data(n: number, analysis: TrackAnalysis): void { this.on[n].analysis = analysis; this.tells(n, analysis); }
  /** The deck holds another track from now on; nobody has said so yet but its positions. */
  puts(n: number, analysis: TrackAnalysis | null, more: Partial<Play> = {}): void {
    if (more.master) this.masters(n);
    this.on[n] = Object.assign({ ref: 'track ' + ++this.refs, analysis, ms: 0, pitch: 1, playing: false, onAir: false, master: false, from: 0 }, more);
  }
  /** The bridge's word on what the deck holds: its name, and its data or none yet. */
  tells(n: number, analysis: TrackAnalysis | null): void { if (this.alive) this.decks.receive({ t: 'track', deck: n, ref: this.on[n].ref, analysis }); }
  /** Something the bridge does `sec` from now. */
  later(sec: number, what: () => void): void { this.todo.push({ at: this.t + sec, what }); }
  private refs = 0;
  private todo: { at: number; what: () => void }[] = [];
  /** One deck is the tempo master: `master` on one takes it from the others, as the button on a player does. */
  set(n: number, more: Partial<Play>): void { if (more.master) this.masters(n); Object.assign(this.on[n], more); this.say(); }
  private masters(n: number): void { for (const k of Object.keys(this.on)) if (Number(k) !== n) this.on[Number(k)].master = false; }
  /** Puts a deck at a beat of its track. */
  cue(n: number, beat: number): void { this.set(n, { ms: at(beat) }); }
  say(): void {
    this.said = this.t;
    if (!this.alive) return;
    for (const k of Object.keys(this.on)) {
      const d = this.on[Number(k)];
      if (this.t < d.from) continue;
      this.decks.receive({ t: 'pos', deck: Number(k), ref: d.ref, ms: d.ms, bpm: TRACK.bpm * d.pitch, playing: d.playing, onAir: d.onAir, master: d.master, at: this.t + this.helper });
    }
  }
  frame(dt = 1 / 60): void {
    this.t += dt;
    for (const k of Object.keys(this.on)) { const d = this.on[Number(k)]; if (d.playing) d.ms += dt * 1000 * d.pitch; }
    this.todo.filter((x) => x.at <= this.t).forEach((x) => { this.todo.splice(this.todo.indexOf(x), 1); x.what(); });
    if (this.t - this.said > 0.03) this.say();
    this.a = Object.assign(heard(this.t, dt, this.t * 2), this.ear);
    this.lead = this.decks.step(this.a, this.show);
    this.frames.push({ t: this.t, lead: this.lead, a: this.a });
  }
  run(sec: number, each?: () => void): void { for (const end = this.t + sec - 1e-9; this.t < end;) { this.frame(); if (each) each(); } }
  beats(n: number, each?: () => void): void { this.run(n * 60 / TRACK.bpm, each); }
  chapter(): string { return this.lead ? storyAt(this.lead.map, this.lead.analysis, this.lead.positionMs).chapter : 'microphone'; }
}

export function at(beat: number): number { return beat < 0 ? TRACK.beats[0].ms + beat * 60000 / TRACK.bpm : TRACK.beats[beat].ms; }
