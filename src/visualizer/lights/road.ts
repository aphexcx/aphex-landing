// The way to the lamps: the rig file and the lights' socket of the deck bridge (bridge/README.md), on the page that the bridge itself
// serves on this Mac. Anywhere else, and where no rig is saved, there are no lights: nothing is worked out, asked or sent.
//
//   GET /local/rig.json   which lights there are and where (README, "The rig room"); read again every few seconds: he may still move one
//   socket /lights        a binary message of 512 bytes, forty times a second: the whole DMX line, channel 1 first; and once for every
//                         connection and every new rig {"t":"rest","dmx":"<512 bytes as base64>"}: what to show when the page is gone
//
// The bridge shows the newest frame, whichever page sent it. So a page that nobody sees says nothing: of two open ones only the one that is
// looked at has the lamps, and one that comes to the front again begins with its rest look.

import { parseRig } from '../../rig/rig';
import { AudioFrame } from '../audio';
import { Colors } from '../scene';
import { Story } from '../story';
import { bridgeUrl } from '../story/decks';
import { stageLights } from './accents';
import { Engine, Key, RATE } from './engine';

const FILE = '/local/rig.json';
const READ_SEC = 5, RETRY_SEC = 1;

/** What the lights need of the director. */
interface Show {
  readonly open: boolean;
  readonly cur: Slot;
  readonly prev: Slot | null;
}
interface Slot { readonly unseen: boolean; readonly clock: { readonly story: Readonly<Story> }; readonly frame: { readonly colors: Colors } }

/** The page as it is seen: the document. */
type Page = Pick<Document, 'hidden' | 'addEventListener'>;

export class Lights {
  private engine: Engine | null = null;
  private text = '';
  private wrong = '';
  private ws: WebSocket | null = null;
  private due = -Infinity;      // when the next frame is
  private last = NaN;           // when the last one was
  private sent = 0;             // frames sent; and in the last whole second
  private second = { from: 0, sent: 0, rate: 0 };
  private rested = false;       // the rest look has been said: on this connection, of this rig, since the page came to the front

  /** `host`: the bridge's; null: this page has none. */
  constructor(private host: string | null, private page: Page) {
    if (host === null) return;
    page.addEventListener('visibilitychange', () => { this.rested = false; });
    const read = (): void => { this.read().then(function () { setTimeout(read, READ_SEC * 1000); }); };
    read();
  }

  /** One frame of the page: every so often one of the lamps' too. */
  step(now: number, a: AudioFrame, show: Show): void {
    const e = this.engine;
    if (!e || this.page.hidden || now < this.due) return;
    this.due = Math.max(this.due + 1 / RATE, now - 1 / RATE); // (forty a second on the mean, whatever the screen's rate)
    // While only the leaving show is on the screen, the story is its own
    const slot = show.cur.unseen && show.prev ? show.prev : show.cur;
    const frame = e.step(now, this.last === this.last ? now - this.last : 0, show.open ? { story: slot.clock.story, beatPos: a.beatPos, bar: a.beatInBar + a.beatPhase, bpm: a.bpm, energy: a.intensity, colors: slot.frame.colors } : null, stageLights.heard);
    this.last = now;
    if (this.ws && this.ws.readyState === 1) {
      if (!this.rested) { this.rested = true; this.ws.send(JSON.stringify({ t: 'rest', dmx: btoa(String.fromCharCode.apply(null, Array.from(e.rest()))) })); }
      this.ws.send(frame);
      this.sent++;
    }
    if (now - this.second.from >= 1) this.second = { from: now, sent: this.sent, rate: (this.sent - this.second.sent) / (now - this.second.from) };
  }

  key(k: Key): void { if (this.engine) this.engine.key(k); }

  /** What is wrong with the rig file, for the setup screen and the stats. */
  trouble(): string { return this.wrong; }
  /** The lights in a line, for the stats; empty where there are none. */
  line(): string {
    const e = this.engine;
    return !e ? '' : 'lights ' + e.plot.rig.fixtures.length + ' · ' + (this.ws && this.ws.readyState === 1 ? Math.round(this.second.rate) + ' a second' : 'NOT SENT: no bridge') + ' · master ' + Math.round(e.master * 100) + '%' +
      (e.blackout ? ' · BLACKOUT' : '') + (e.hold ? ' · HELD' : '');
  }

  private async read(): Promise<void> {
    let text = '';
    try {
      const r = await fetch(FILE, { cache: 'no-store' });
      if (r.ok) text = await r.text();
    } catch (e) { /* the bridge is away: what was read stands */ }
    if (!text || text === this.text) return;
    this.text = text;
    try { this.take(new Engine(parseRig(text))); this.wrong = ''; } catch (e) { this.wrong = 'rig.json cannot be used, ' + (this.engine ? 'the lights stay as they were' : 'no lights') + ': ' + (e instanceof Error ? e.message : String(e)); }
  }

  private take(e: Engine): void {
    if (this.engine) { e.master = this.engine.master; e.blackout = this.engine.blackout; }
    this.engine = e;
    this.rested = false;
    if (!this.ws) this.connect();
  }

  private connect(): void {
    const ws = this.ws = new WebSocket('ws://' + this.host + '/lights');
    this.rested = false;
    ws.onclose = () => { setTimeout(() => this.connect(), RETRY_SEC * 1000); };
  }
}

/** The page's lights: those of the bridge that serves it, or none. */
export function openLights(at: { protocol: string; hostname: string; host: string }, page: Page): Lights { return new Lights(bridgeUrl(at) ? at.host : null, page); }
