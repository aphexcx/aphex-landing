// A rehearsal: one track played in the page with its map, as if a deck played it, to watch a scene's whole story
// against real music without any deck.
//
//   ?rehearse                          the made-up track (made-up.ts): every chapter in under three minutes
//   ?rehearse=<analysis>&audio=<media> a track of this Mac: its analysis (JSON) and its sound, both from the same
//                                      server as the page; without audio it runs in silence, read off its waveform
//   &from=<chapter>                    starts eight beats before that chapter first begins
//   [ and ]                            back and on by a chapter, while it plays
//
// It says to the page what the deck bridge would say (decks.ts), so what is rehearsed is what runs in the show.

import { bridgeOf, Link } from '../../bridge';
import { AudioEngine } from '../audio';
import { Chapter, CHAPTERS } from '../story';
import { connectDecks, Decks, readLocal } from './decks';
import { madeUp } from './made-up';
import { readAnalysis, TrackAnalysis } from './map';
import { loadSound } from './sound';

/** A sound held in memory (or none: silence), round and round, and where it is to the sample. */
class Tape {
  private node: AudioBufferSourceNode | null = null;
  private from = 0;    // where the track stood (s) ...
  private at = NaN;    // ... at this time of the context; NaN: not started

  constructor(private ctx: AudioContext, private out: AudioNode, private buffer: AudioBuffer | null, private sec: number) {}

  /** Where the track is (ms). */
  ms(): number {
    const t = this.at === this.at ? this.from + Math.max(0, this.ctx.currentTime - this.at) : this.from;
    return (t % this.sec) * 1000;
  }
  playing(): boolean { return this.at === this.at && this.ctx.state === 'running'; }
  play(): void { if (this.at !== this.at) this.start(this.from); }
  seek(ms: number): void {
    const s = Math.max(0, Math.min(this.sec - 0.01, ms / 1000));
    if (this.at === this.at) this.start(s); else this.from = s;
  }
  private start(s: number): void {
    if (this.node) { this.node.stop(); this.node.disconnect(); this.node = null; }
    this.from = s;
    this.at = this.ctx.currentTime;
    if (!this.buffer) return;
    this.node = this.ctx.createBufferSource();
    this.node.buffer = this.buffer;
    this.node.loop = true;
    this.node.connect(this.out);
    this.node.start(this.at, s);
  }
}

/** A file of the page's own server; anything else is refused. */
function own(url: string): string {
  const u = new URL(url, location.href), bridge = bridgeOf(location);
  if (u.origin !== location.origin || !bridge || !bridge.own) throw new Error('a file is played only by a page of this Mac, from its own server: ' + url);
  return u.href;
}

/** Eight beats before the `nth` time a chapter begins, for the tools and ?from (ms); null when the track has none. */
export function before(chapters: { chapter: Chapter; fromBeat: number }[], beats: TrackAnalysis['beats'], chapter: string, nth = 0, lead = 8): number | null {
  const c = chapters.filter(function (x) { return x.chapter === chapter; })[nth];
  return c ? beats[Math.max(0, Math.min(beats.length - 1, Math.round(c.fromBeat) - lead))].ms : null;
}

/** What the capture tool holds on to (window.__rehearsal; window.__rehearsalFailed says why there is none). */
export interface Rehearsal {
  analysis: TrackAnalysis;
  chapters(): { chapter: Chapter; fromBeat: number; toBeat: number }[];
  ms(): number;
  playing(): boolean;
  seek(ms: number): void;
  /** Holds the music where it is, and lets it go on. */
  hold(on: boolean): Promise<void>;
}

function start(params: URLSearchParams, audio: AudioEngine): Decks {
  const w = window as unknown as { __viz?: { ready?: boolean }; __rehearsal?: Rehearsal; __rehearsalFailed?: string };
  const decks = new Decks();
  const ctx = new AudioContext();
  const out = ctx.createGain();
  out.connect(ctx.destination);  // it is heard
  audio.useSource(ctx, out);     // and the page hears it as it hears the room
  const wake = function (): void { if (ctx.state === 'suspended') ctx.resume().catch(function () { /* asked again with the next click */ }); };
  window.addEventListener('click', wake);
  window.addEventListener('keydown', wake);

  const run = function (analysis: TrackAnalysis, player: Tape): void {
    decks.receive({ t: 'track', deck: 1, ref: 'rehearsed', analysis });
    const chapters = function (): { chapter: Chapter; fromBeat: number; toBeat: number }[] { return decks.chapters(1); };
    const from = params.get('from');
    if (from) {
      const ms = before(chapters(), analysis.beats, from);
      if (ms !== null) player.seek(ms); else console.warn('rehearsal: the track has no chapter ' + from + ' (' + CHAPTERS.join(', ') + ')');
    }
    let begun = false;
    setInterval(function () {
      // Not before the scenes are ready and the browser lets it sound: nobody misses the beginning
      if (!begun && w.__viz && w.__viz.ready && ctx.state === 'running') { begun = true; player.play(); }
      decks.receive({ t: 'pos', deck: 1, ref: 'rehearsed', ms: player.ms(), bpm: analysis.bpm, playing: player.playing(), onAir: true, master: true, pitch: 0, at: performance.now() / 1000 });
    }, 25);
    window.addEventListener('keydown', function (e) {
      if (e.key !== '[' && e.key !== ']') return;
      const at = player.ms(), c = chapters().map(function (x) { return analysis.beats[Math.min(analysis.beats.length - 1, x.fromBeat)].ms; });
      const to = e.key === ']' ? c.filter(function (x) { return x > at + 50; })[0] : c.filter(function (x) { return x < at - 1500; }).pop();
      if (to !== undefined) player.seek(to);
    });
    w.__rehearsal = { analysis, chapters, ms: function () { return player.ms(); }, playing: function () { return player.playing(); }, seek: function (ms) { player.seek(ms); },
      hold: function (on) { return on ? ctx.suspend() : ctx.resume(); } };
  };

  const file = params.get('rehearse');
  if (!file) {
    const t = madeUp();
    const b = ctx.createBuffer(1, t.sound.length, t.rate);
    b.getChannelData(0).set(t.sound);
    run(t.analysis, new Tape(ctx, out, b, t.sound.length / t.rate));
    return decks;
  }
  const media = params.get('audio');
  (async function (): Promise<void> {
    const [track, sound] = await Promise.all([
      fetch(own(file)).then(function (r) { if (!r.ok) throw new Error('the analysis is not there (' + r.status + '): ' + file); return r.json(); }),
      media ? loadSound(ctx, own(media)) : null,
      readLocal(decks, bridgeOf(location)!),
    ]);
    const analysis = readAnalysis(track);
    run(analysis, new Tape(ctx, out, sound, sound ? sound.duration : analysis.durationSec));
  })().catch(function (e) {
    const why = String(e && e.message ? e.message : e);
    console.error('rehearsal: ' + why);
    w.__rehearsalFailed = why;
    const note = document.createElement('div'); // over the picture: a rehearsal that cannot run must say so
    note.textContent = 'No rehearsal: ' + why;
    note.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:4;padding:12px 16px;background:#400;color:#fff;font:14px/1.5 ui-monospace,Menlo,monospace';
    document.body.appendChild(note);
  });
  return decks;
}

/**
 * The page's decks: a rehearsal (?rehearse), the deck bridge's where the page has one (bridge.ts), or none (they are then never
 * heard of, and the microphone tells the story). `sounds`: they bring their own sound, so no microphone is asked for.
 * `link`: how the page stands with the bridge; null: it looks for none.
 */
export function openDecks(params: URLSearchParams, audio: AudioEngine): { decks: Decks; sounds: boolean; link: Link | null } {
  if (params.has('rehearse')) return { decks: start(params, audio), sounds: true, link: null };
  const bridge = params.has('demo') ? null : bridgeOf(location);
  return bridge ? Object.assign(connectDecks(bridge), { sounds: false }) : { decks: new Decks(), sounds: false, link: null };
}
