// Performance mode: what a click, a key or the mouse does to the show.
//
// SETUP is the page before its first click or key: the intro is up, and so is a plain line when the
// microphone is blocked or missing. SHOW begins with the first click or key and never goes back: nothing
// is drawn over the picture, a plain key does nothing, and the operator's keys are the same letters with
// Shift held. A click or any key enters fullscreen when the page is not in it; only Shift+F leaves it.

export type Mode = 'setup' | 'show';

/** What the operator asked for: a scene number to lock (1-9), or one of these. */
export type Act = 'hud' | 'next' | 'prev' | 'auto' | 'palette' | number;

export interface Input {
  type: 'click' | 'dblclick' | 'key' | 'move';
  /** KeyboardEvent.code: the key's place on the keyboard, whatever the layout. */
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
}

/** The operator's keys, all with Shift held. */
const SHIFTED: { [code: string]: Act } = {
  KeyH: 'hud', ArrowRight: 'next', KeyN: 'next', ArrowLeft: 'prev',
  KeyL: 'auto', Digit0: 'auto', KeyP: 'palette',
  Digit1: 1, Digit2: 2, Digit3: 3, Digit4: 4, Digit5: 5, Digit6: 6, Digit7: 7, Digit8: 8, Digit9: 9,
};

export function decide(mode: Mode, inp: Input): Effect {
  const none: Effect = { mode, fullscreen: null, act: null, cursor: false };
  if (inp.type === 'move') return { mode, fullscreen: null, act: null, cursor: mode === 'setup' };
  if (inp.type === 'dblclick') return none;
  if (inp.type === 'click') return { mode: 'show', fullscreen: 'enter', act: null, cursor: false };
  // A key. The browser's own (with Ctrl, Alt or Cmd, and Escape, its way out of fullscreen) and a key
  // held down are not the page's.
  if (inp.ctrl || inp.alt || inp.meta || inp.repeat || inp.code === 'Escape') return none;
  if (inp.shift && inp.code === 'KeyF') return { mode: 'show', fullscreen: 'toggle', act: null, cursor: false };
  const act = inp.shift && inp.code && Object.prototype.hasOwnProperty.call(SHIFTED, inp.code) ? SHIFTED[inp.code] : null;
  return { mode: 'show', fullscreen: 'enter', act, cursor: false };
}

/** How long an operator's stats overlay stays up by itself (seconds). */
export const HUD_SEC = 60;
