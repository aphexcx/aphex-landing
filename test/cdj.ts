// A finer booth than booth.ts: a CDJ-3000's packets (its position 33 times a second, a beat, its status 5 times), what
// beat-link 8.0.0 (TimeFinder) and the deck bridge (DeckLink.sendPositions) make of them, and the page: Decks and the
// Director together. Written after reading both sources; no real player has been measured.
import { AudioFrame } from '../src/visualizer/audio';
import { Decks, DeckMessage, Lead } from '../src/visualizer/story/decks';
import { Director } from '../src/visualizer/director';
import { buildMap, TrackAnalysis } from '../src/visualizer/story/map';
import { Scene } from '../src/visualizer/scene';
import { madeUp } from '../src/visualizer/story/made-up';
export const BASE = madeUp().analysis;
export const MAP = buildMap(BASE);
export const BEAT = 60000 / BASE.bpm;
export function named(n: string, more: Partial<TrackAnalysis> = {}): TrackAnalysis { return Object.assign({}, BASE, { id: n + '|nobody|167', title: n }, more); }
export const ms = (b: number): number => { const n = BASE.beats.length; const i = Math.max(0, Math.min(n - 1, Math.floor(b))); return BASE.beats[i].ms + (b - i) * BEAT; };
export function gridBeat(m: number): number { let i = 0; while (i + 1 < BASE.beats.length && BASE.beats[i + 1].ms <= m) i++; return i; }

/** A real player: a position in ms, playing, one loop. */
export class Cdj {
  ms = 0; playing = false; onAir = false; loop: [number, number] | null = null; master = false; link = true; pitch = 1;
  /** It tells of its loop with its status, as a CDJ-3000 does; and what it last told. */
  tells = true; statusLoop: { from: number; to: number } | null = null;
  statusPlaying = false; precisePhase = 0; statusPhase = 0;
  /** The track it holds, the one its last status named, when a status first did, and the one the bridge has told of. */
  ref: string; statusRef: string; namedAt = -9; told: string; data: TrackAnalysis | null = null; answer = 0;
  // TimeFinder's last TrackPositionUpdate
  pos: { ms: number; t: number; playing: boolean; beat: number } | null = null; last = -9;
  constructor(public n: number, public beatPackets = true) { this.precisePhase = n * 0.007; this.statusPhase = n * 0.031; this.ref = this.statusRef = this.told = 'on deck ' + n; }
  /** Another track on it, its data with the page `answer` seconds after its name. */
  load(data: TrackAnalysis, answer: number, ms: number, playing: boolean): void { Object.assign(this, { ref: data.title, data, answer, ms, playing, loop: null }); }
  tick(t: number, dt: number): void { // 1 ms
    const was = this.ms;
    let beat = false;
    if (this.playing) {
      this.ms += dt * 1000 * this.pitch;
      if (gridBeat(this.ms) !== gridBeat(was)) beat = true;
      if (this.loop && this.ms >= this.loop[1]) { this.ms = this.loop[0] + (this.ms - this.loop[1]); beat = true; }
    }
    if (!this.link) return;
    if ((t - this.statusPhase) % 0.2 < dt) {                                              // status packets: 5 a second
      this.statusPlaying = this.playing;
      const step = function (ms: number): number { return Math.floor(Math.floor(ms / 65.536) * 65.536) + 33; }; // (in steps, and the bridge says their middle)
      this.statusLoop = this.loop && this.tells ? { from: step(this.loop[0]), to: step(this.loop[1]) } : null;
      if (this.statusRef !== this.ref) { this.statusRef = this.ref; this.namedAt = t; }
    }
    if (beat && this.beatPackets && this.pos) {                                           // TimeFinder.beatListener
      const into = this.pos.ms - BASE.beats[this.pos.beat].ms;
      const k = into >= BEAT / 5 ? Math.min(this.pos.beat + 1, BASE.beats.length - 1) : this.pos.beat;
      this.pos = { ms: BASE.beats[k].ms, t, playing: true, beat: k }; this.last = t;
    }
    if ((t - this.precisePhase) % 0.03 < dt) {                                            // TimeFinder.positionListener
      this.pos = { ms: Math.floor(this.ms), t, playing: this.statusPlaying, beat: gridBeat(this.ms) }; this.last = t;
    }
  }
}
export class Rig {
  t = 0; page: Decks; director: Director; cdjs: Cdj[] = [];
  log: string[] = []; drops: number[] = []; a: AudioFrame = {} as AudioFrame; lead: Lead | null = null; frames = 0;
  each: (() => void) | null = null; mixer = true;
  constructor(pairing: { [id: string]: string } = {}, names = ['Horizon', 'Sign', 'Black Hole', 'Lattice', 'Nixie']) {
    this.page = new Decks(() => this.t); this.page.setLocal(pairing, []);
    const scenes = names.map((name) => ({ name, kind: 'both', scene: null, camera: null, bloom: 1, enter() { /* */ }, update() { /* */ }, resize() { /* */ } })) as unknown as Scene[];
    this.director = new Director(scenes, 0, 5);
    const h = this.director.handOver.bind(this.director);
    this.director.handOver = (s, a, drop) => { const from = this.director.cur.scene.name; const r = h(s, a, drop); this.log.push(this.t.toFixed(2) + ' s hand-over(' + s + '): ' + from + ' -> ' + this.director.cur.scene.name + ' dir ' + (this.director.change ? this.director.change.dir : '-')); return r; };
  }
  /** A track message without a name is about the one track that deck has in these tests. */
  send(m: Partial<DeckMessage>): void { this.page.receive(Object.assign('deck' in m ? { ref: 'on deck ' + m.deck } : {}, m) as DeckMessage); }
  k = 0; micBeat = 0;
  private later: { at: number; m: DeckMessage }[] = [];
  step(): void { // 1 ms
    this.k++; const dt = 0.001; this.t = this.k * dt;
    for (const c of this.cdjs) c.tick(this.t, dt);
    for (const c of this.cdjs) if (c.told !== c.statusRef) {                               // TrackLoader: the name at once, the data when it is there
      const ref = c.told = c.statusRef;
      this.send({ t: 'track', deck: c.n, ref, analysis: null });
      this.later.push({ at: this.t + c.answer, m: { t: 'track', deck: c.n, ref, analysis: c.data } });
    }
    for (const x of this.later.filter((y) => y.at <= this.t)) { this.later.splice(this.later.indexOf(x), 1); this.send(x.m); }
    if (this.k % 25 === 0) for (const c of this.cdjs) {                                   // DeckLink.sendPositions
      const p = c.pos; if (!p || p.t < c.namedAt) continue;                                  // (one from before its name is the old track's)
      if (!p.playing && (this.k / 25) % 8 !== 0) continue;
      if (this.t - c.last > 1) continue;
      this.send({ t: 'pos', deck: c.n, ref: c.statusRef, ms: p.playing ? p.ms + (this.t - p.t) * 1000 * c.pitch : p.ms, bpm: BASE.bpm * c.pitch, playing: p.playing, onAir: this.mixer ? c.onAir : null, master: c.master, at: this.t + 1000, loop: c.statusLoop });
    }
    if (this.k % 17 === 0) this.frame(0.017);
  }
  ear: Partial<AudioFrame> = {};
  frame(dt: number): void {
    const bp = this.t * 2, k = Math.floor(bp);
    this.a = Object.assign({ time: this.t, dt, bpm: 120, beatPos: bp, beatPhase: bp - k, beatIndex: k, beatInBar: k % 4, barPhase: (bp % 4) / 4, beat: 0, kick: 0, bass: 0, mid: 0, high: 0, level: 0,
      intensity: 0.65, dropFlash: 0, micState: 'off', hasSignal: false, locked: false, confidence: 0, breakdown: false, onBeat: Math.floor(bp - dt * 2) < k, onKick: false, onBar: false, onPhrase: false, onDrop: false, onBreakdown: false, onFalseReturn: false }, this.ear);
    const pal = this.director.paletteName();
    this.lead = this.page.step(this.a, this.director);
    this.director.update(this.a, this.lead);
    if (this.a.onDrop) { this.drops.push(this.t); this.log.push(this.t.toFixed(2) + ' s onDrop, story ' + this.director.cur.clock.story.chapter + ', palette ' + (pal === this.director.paletteName() ? 'same' : 'CHANGED') + ', effect ' + (this.director.view.over ? 'plays' : 'none')); }
    this.frames++;
    if (this.each) this.each();
  }
  run(sec: number): void { for (const end = this.k + Math.round(sec * 1000); this.k < end;) this.step(); }
}
