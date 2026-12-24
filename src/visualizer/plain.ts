// The plain story: what the page does with a show that has no story of its own yet (scene.ts: Scene.story). The show
// itself is not touched. It hears the sound turned up and down by the chapter, travels faster or slower, and the
// page's own passes (main.ts) move the camera, the bloom and the light over its picture:
//
//   intro      comes up out of a softer light
//   groove     the show, a little held back: the peak must have somewhere to go
//   breakdown  floats: the picture breathes and rolls slowly like a boat at anchor, the light softens and blooms
//   build      closes in: the pace rises, the picture creeps closer and shakes on the beat, then twice, then four
//              times a beat, its light streaks outwards from the middle and the edges go dark; when the drop's
//              beat is known, the light draws in just before it
//   drop       lets go: the fastest and the biggest moment. One of the shared drop effects (director.ts), the picture
//              right up close and falling back into place over a bar, and every beat punches
//   peak       pumps harder than the groove, and harder after each drop
//   outro      calms down, the edges darken, and it can stay so for minutes
//
// The light never pulses with the build's faster and faster beats: that would be a strobe over the whole screen.

import { AudioFrame } from './audio';
import { Story } from './story';

export interface PlainLook {
  /** How much of each beat and kick the show hears (never over 1: shows count on it). */
  pump: number;
  /** The least the show hears of the music's intensity: a build wakes it up while the kick is still away. */
  energy: number;
  /** How fast it travels, against its usual pace. */
  pace: number;
  /** The page's passes: how close the picture is (1: whole), its roll (radians), the extra colour split, the light streaking outwards from the middle, the dark closing in from the edges, the bloom, the light. */
  zoom: number;
  roll: number;
  split: number;
  rush: number;
  close: number;
  glow: number;
  light: number;
}

/** What the page does over a show that tells its own story: nothing. */
export const AS_IT_IS: Readonly<PlainLook> = Object.freeze({ pump: 1, energy: 0, pace: 1, zoom: 1, roll: 0, split: 0, rush: 0, close: 0, glow: 1, light: 1 });

function smooth(x: number): number { x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); }

/** The parts of the look a chapter leaves alone. */
const CALM = { energy: 0, zoom: 1, roll: 0, split: 0, rush: 0, close: 0 };

/** Where a chapter stands `p` through it, before the beat is added. */
export function chapterLook(s: Story): PlainLook {
  const stakes = Math.min(1, Math.max(0, s.drops - 1) * 0.5); // the second drop is bigger than the first, the third the most
  const e = Math.pow(s.p, 1.5);
  switch (s.chapter) {
    case 'intro': return Object.assign({}, CALM, { pump: 0.6 + 0.2 * s.p, pace: 0.9 + 0.1 * s.p, glow: 1, light: 0.8 + 0.2 * smooth(s.p) });
    case 'groove': return Object.assign({}, CALM, { pump: 0.8, pace: 1, glow: 1, light: 1 });
    case 'breakdown': return Object.assign({}, CALM, { pump: 0.5, pace: 0.9, zoom: 1.05 + 0.02 * (1 - Math.cos(s.beatsIn * Math.PI / 16)), roll: 0.022 * Math.sin(s.beatsIn * Math.PI / 32), close: 0.35, glow: 1.5, light: 0.9 });
    case 'build': return { pump: 0.6 + 0.4 * s.p, energy: 0.2 + 0.65 * e, pace: 1 + 1.3 * e, zoom: 1.05 + 0.1 * e, roll: 0, split: 0.006 * e, rush: 0.04 + 0.26 * e, close: 0.35 + 0.65 * e, glow: 1.4 + 0.05 * e, light: 0.9 + 0.1 * e };
    case 'drop': return Object.assign({}, CALM, { pump: 1, energy: 1, pace: 1.3 + 0.9 * Math.exp(-s.beatsIn / 3), zoom: 1 + (0.24 + 0.05 * stakes) * Math.exp(-s.beatsIn / 1.3), rush: 0.3 * Math.exp(-s.beatsIn / 1.5), glow: 1.15 + 0.15 * stakes, light: 1.06 + 0.06 * Math.exp(-s.beatsIn / 2) });
    case 'peak': return Object.assign({}, CALM, { pump: 1, pace: 1.15 + 0.1 * stakes, glow: 1.15 + 0.15 * stakes, light: 1.06 });
    case 'outro': {
      const k = 1 - Math.exp(-s.beatsIn / 16);
      return Object.assign({}, CALM, { pump: 0.85 - 0.4 * k, pace: 1 - 0.5 * k, close: 0.8 * k, glow: 1 + 0.35 * k, light: 1 - 0.25 * k });
    }
  }
}

/** The picture's punch towards the viewer on the music's beat, as a share of its size. */
export function punch(s: Story, a: AudioFrame): number {
  const stakes = Math.min(1, Math.max(0, s.drops - 1) * 0.5);
  const hit = function (perBeat: number): number { const x = a.beatPos * perBeat; return Math.exp(-5 * (x - Math.floor(x))); };
  if (s.chapter === 'build') return (0.004 + 0.012 * s.p) * hit(s.p < 0.5 ? 1 : s.p < 0.75 ? 2 : 4);
  if (s.chapter === 'drop') return (0.035 + 0.01 * stakes) * hit(1); // (the detector's intensity takes beats to rise)
  if (s.chapter === 'peak') return (0.016 + 0.008 * stakes) * hit(1) * Math.min(1, a.intensity);
  return 0;
}

/** However fast the chapter asks it to go, a show travels at most this much a beat (its usual pace with the kick in is 1). */
const TOP_PACE = 2.2;
/** The breath before the drop: how much of the light is left when its first beat is known to be this near. */
export function hush(s: Story): number { return s.chapter === 'build' && s.toDrop !== null && s.toDrop < 1 ? 1 - 0.65 * smooth(1 - s.toDrop) : 1; }

/** The page's own pace, in beats of travel a beat: full speed with the kick, a slow drift in breakdowns. */
export function paceOf(intensity: number): number { return Math.min(1, 0.12 + 0.9 * intensity); }

const KEYS = Object.keys(AS_IT_IS) as Array<keyof PlainLook>;
/** The look goes from one chapter to the next over about this many beats; a drop takes it at once. */
const GLIDE_BEATS = 1.5;

/** One show's plain story: eased from chapter to chapter, whatever chapter follows whatever. */
export class PlainStory {
  private at: PlainLook | null = null;
  /** What the show hears: the page's sound, with the chapter's hand on the levels. */
  readonly heard = {} as AudioFrame;
  /** This frame's look, the punch of the beat in it. */
  look: PlainLook = Object.assign({}, AS_IT_IS);
  /** How far it has travelled beyond the page's own pace, in beats. */
  travel = 0;

  /** `beats` of music since the last frame; the page's own pace travelled `travelled` of them. */
  update(s: Story, a: AudioFrame, beats: number, travelled: number): void {
    const to = chapterLook(s);
    if (!this.at || (s.entered && s.chapter === 'drop')) this.at = to;
    else {
      const k = 1 - Math.exp(-Math.max(0, beats) / GLIDE_BEATS);
      for (const key of KEYS) this.at[key] += (to[key] - this.at[key]) * k;
    }
    const l = this.at;
    const hit = punch(s, a); // each punch throws the light out a little too
    this.look = Object.assign({}, l, { zoom: l.zoom * (1 + hit), rush: l.rush + 2.5 * hit, light: l.light * hush(s) });
    const h = Object.assign(this.heard, a);
    h.beat = a.beat * l.pump;
    h.kick = a.kick * l.pump;
    h.intensity = Math.max(a.intensity, l.energy);
    // It travels as fast as what it hears says
    this.travel += Math.min(TOP_PACE, paceOf(h.intensity) * l.pace) * beats - travelled;
  }
}

/** Under this nobody sees the rush, and the page does not draw it (main.ts). It opens from 0: nothing steps. */
const RUSH_GATE = 0.015;
export function rushSeen(rush: number): number { return rush > RUSH_GATE ? rush - RUSH_GATE : 0; }

/** The page's look between two shows, `t` of the way (0: only `a`, 1: only `b`). */
export function blendLook(a: Readonly<PlainLook>, b: Readonly<PlainLook>, t: number): PlainLook {
  const r: PlainLook = Object.assign({}, a);
  for (const key of KEYS) r[key] += (b[key] - a[key]) * t;
  return r;
}
