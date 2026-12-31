// Performance mode: what a click, a key, the mouse or the trackpad does to the show.
//
// SETUP is the page before its first click or key: the intro is up, and so is a plain line when the
// microphone is blocked or missing. SHOW begins with the first click or key and never goes back: nothing
// is drawn over the picture, a plain key does nothing, and the operator's keys are the same letters with
// Shift held. A click or any key enters fullscreen when the page is not in it; only Shift+F leaves it.
// In SHOW the browser's own actions on the page (its shortcuts, the context menu, pinch zoom, the middle
// button) are cancelled too, so that nothing appears over the picture.

import { AudioFrame } from './audio';
import { Key } from './lights/engine';
import { Story } from './story';

export type Mode = 'setup' | 'show';

/** What the operator asked for: a scene number to lock (1-9), one of these, or something of the room's lights (lights/engine.ts). */
export type Act = 'hud' | 'next' | 'prev' | 'auto' | 'palette' | number | { lights: Key };

export interface Input {
  /** menu: the context menu (a right-click); zoom: a pinch or Ctrl+wheel; aux: the middle button. */
  type: 'click' | 'dblclick' | 'key' | 'move' | 'menu' | 'zoom' | 'aux';
  /** The key, as keyCode() gives it: KeyA-KeyZ by the letter the layout types, else the key's place. */
  code?: string;
  shift?: boolean;
  ctrl?: boolean;
  alt?: boolean;
  meta?: boolean;
  repeat?: boolean;
}

export interface Effect {
  mode: Mode;
  fullscreen: 'enter' | 'toggle' | null;
  act: Act | null;
  /** Show the cursor for a moment (only ever in SETUP). */
  cursor: boolean;
  /** Cancel what the browser would do with this input. */
  cancel: boolean;
  /** A gesture for the audio: resume it, and ask again for a microphone that was refused. */
  poke: boolean;
}

/** The key that flashes the room's lights for as long as it is down. */
export const FLASH_KEY = 'Space';
/** The operator's keys, all with Shift held. */
const SHIFTED: { [code: string]: Act } = {
  KeyH: 'hud', ArrowRight: 'next', ArrowLeft: 'prev', KeyL: 'auto', Digit0: 'auto', KeyP: 'palette',
  KeyB: { lights: 'blackout' }, KeyK: { lights: 'hold' }, ArrowUp: { lights: 'up' }, ArrowDown: { lights: 'down' }, [FLASH_KEY]: { lights: 'flash' },
  Digit1: 1, Digit2: 2, Digit3: 3, Digit4: 4, Digit5: 5, Digit6: 6, Digit7: 7, Digit8: 8, Digit9: 9,
};

/** A letter goes by what the layout types (Shift+H is H on Dvorak too); any other key by its place. */
export function keyCode(key: string, code: string): string {
  return /^[a-z]$/i.test(key) ? 'Key' + key.toUpperCase() : code;
}

export function decide(mode: Mode, inp: Input): Effect {
  const show = mode === 'show';
  const e: Effect = { mode, fullscreen: null, act: null, cursor: false, cancel: false, poke: false };
  if (inp.type === 'move') { e.cursor = !show; return e; }
  if (inp.type === 'dblclick') return e;
  if (inp.type === 'menu' || inp.type === 'zoom' || inp.type === 'aux') { e.cancel = show; return e; }
  if (inp.type === 'click') return { mode: 'show', fullscreen: 'enter', act: null, cursor: false, cancel: false, poke: true };
  // A key. Escape is the browser's way out of fullscreen and cannot be held back.
  if (inp.code === 'Escape') return e;
  // The browser's shortcuts (Ctrl, Alt or Cmd held): its own in setup, held back in the show
  if (inp.ctrl || inp.alt || inp.meta) { e.cancel = show; return e; }
  e.cancel = true;
  if (inp.repeat) return e; // a key held down does not repeat its action
  e.mode = 'show';
  e.poke = !show; // a plain key in the show does nothing at all
  // Shift alone starts the show but asks for no fullscreen: Shift+F's own keydown decides that
  if (inp.code === 'ShiftLeft' || inp.code === 'ShiftRight') return e;
  if (inp.shift && inp.code === 'KeyF') { e.fullscreen = 'toggle'; e.poke = true; return e; }
  e.fullscreen = 'enter';
  if (inp.shift && inp.code && Object.prototype.hasOwnProperty.call(SHIFTED, inp.code)) { e.act = SHIFTED[inp.code]; e.poke = true; }
  return e;
}

/** The stats overlay's text is written this often (seconds), and at once when what it counts of the music has moved on. */
const WRITE_SEC = 0.25;

/** The stats overlay: up from its key's press to the next one, with no clock of its own. */
export class Stats {
  private since = Infinity;
  private shown = '';
  constructor(public on: boolean) {}
  key(): void { this.on = !this.on; this.since = Infinity; }
  /**
   * Is the text written in this frame? Yes in the one in which a beat begins, or the chapter or the leading deck is another:
   * the numbers are read against the music. Not in every frame, which belongs to the picture. `deck` is the decks' line, whose
   * tempo, behind the ' at ', runs with the pitch fader and waits its turn.
   */
  due(dt: number, a: Pick<AudioFrame, 'beatInBar' | 'beatIndex'>, s: Readonly<Story>, deck: string): boolean {
    if (!this.on) return false;
    const now = a.beatInBar + ' ' + a.beatIndex + ' ' + Math.floor(s.beatsIn) + ' ' + s.chapter + ' ' + deck.split(' at ')[0];
    this.since += dt;
    if (this.since <= WRITE_SEC && now === this.shown) return false;
    this.since = 0;
    this.shown = now;
    return true;
  }
}
