// What a scene says to the room's lights: a few words, in the same frame in which it draws the thing on the screen. The light
// language (language.ts) goes on underneath; a scene that says nothing has it alone.
//
//   import { stageLights } from '../lights/accents';
//   stageLights.flash(left, [0.7, 0.8, 1], 'bars', -0.4);   // in update(), each frame, as strong as the strike is on the screen
//
// A colour is one of the picture's (a THREE.Color, or red, green and blue, in linear light); a lamp gives it as full as it goes, and how
// bright is said beside it. Levels are as the eye sees them: 0.5 looks half as bright as 1.
//
// A word holds for its own frame and no longer: a scene says it for as long as it is so, with its own swell and fall, and when it
// says nothing more it is over. (Nothing has to be taken back, whatever the deck does.) Where two scenes are on the screen, each
// has as much of a say as it has of the picture. None of it goes past the flash limit (guard.ts), and on a page without a rig
// nobody hears it.

import { Rgb } from './plot';

/** (The sticks go with the bars: a colour from the floor up.) */
export type Where = 'all' | 'bars' | 'heads' | 'big' | 'ceiling';

/** A colour as a scene has it. */
export type Tone = Rgb | { r: number; g: number; b: number };
/** The same as full as it goes: its strongest part 1. */
export function full(c: Tone): Rgb {
  const [r, g, b] = Array.isArray(c) ? c : [c.r, c.g, c.b], m = Math.max(r, g, b);
  return m > 1e-3 ? [Math.max(0, r) / m, Math.max(0, g) / m, Math.max(0, b) / m] : [1, 1, 1];
}

export type Word =
  | { what: 'flash'; much: number; colour: Rgb; where: Where; at: number | null }
  | { what: 'wash'; much: number; colour: Rgb; where: Where; level: number | null }
  | { what: 'dark'; much: number }
  | { what: 'look'; much: number; to: [number, number, number] };

export class Accents {
  /** What is said in this frame by the scenes on the screen; the engine reads it. */
  heard: Word[] = [];
  private said: Word[] = [];

  /**
   * A light of its own on top of what is there: `strength` 0 to 1, and up to 1.4 with the white LEDs on top. `at`: where it comes from, as the
   * picture has it, -1 at its left edge to 1 at its right: the lamps there have it whole, those at the other end a third of it. Left out: all alike.
   */
  flash(strength: number, colour: Tone, where: Where = 'all', at: number | null = null): void { if (strength > 0) this.said.push({ what: 'flash', much: strength, colour: full(colour), where, at }); }
  /** Takes the lights over: `amount` 0 (as they were) to 1 (this colour alone). With a `level` (0 to 1) also how bright they are; without one they keep their own beat. */
  wash(amount: number, colour: Tone, where: Where = 'bars', level: number | null = null): void { if (amount > 0) this.said.push({ what: 'wash', much: Math.min(1, amount), colour: full(colour), where, level }); }
  /** The room goes dark: 1 is black. A drop's first beat is not held back by it. */
  dark(amount: number): void { if (amount > 0) this.said.push({ what: 'dark', much: Math.min(1, amount) }); }
  /** A point for the heads to look at: from the left (-1) to the right (1), from the floor (0) to the ceiling (1), from the DJ (0) to the crowd (1). */
  look(x: number, y: number, z: number, amount = 1): void { if (amount > 0) this.said.push({ what: 'look', much: Math.min(1, amount), to: [x, y, z] }); }

  /** A frame begins: nothing is said yet (main.ts). */
  begin(): void { this.heard = []; this.said = []; }
  /** A scene has been updated for the screen, where it has `share` of the picture: what it said counts so much (main.ts). A scene made ready behind the screen is not heard. */
  take(share: number): void {
    for (const w of this.said) { w.much *= share; if (w.much > 0) this.heard.push(w); }
    this.said = [];
  }
}

/** The one that all scenes speak to. */
export const stageLights = new Accents();
