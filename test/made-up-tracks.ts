// Made-up tracks for the story's tests: a list of sections becomes the data a deck gives (beat grid, band heights
// 150 times a second, phrases). No real track is in here, nor may one ever be: the repo is public.
import { TrackAnalysis } from '../src/visualizer/story/map';

/**
 * What a section plays:
 * drums  the kick, no bass (how a mix version opens and ends)
 * full   the kick and the bass, with the hats and a lead
 * lean   the kick and the bass, and hardly anything over them
 * most   a groove that lacks a little of its bass, and its lead
 * half   a groove at about three quarters of its weight
 * fade   a groove that sinks away
 * pads   no kick, no bass: chords and air
 * hum    no kick, but a bass note held as loud as the groove's
 * perc   no kick, no bass, but hats and claps going on over the pads
 * rise   pads whose highs climb bar by bar
 * roll   the kick is back without the bass, and the highs climb: the way up to a drop
 * lift   the groove goes on, and a riser climbs over it: its noise fills the gaps between the beats
 * surge  the kick and the bass thin out, and the riser goes on climbing
 * swell  no kick, no bass: a riser that is not loud climbs a little over them
 * crash  no kick, no bass: a loud hiss that sinks to half and is cut off
 * splash no kick, no bass: a crash softer than any riser
 * gust   no kick, no bass: pads, and in the third bar a loud hiss that has nearly gone in the fourth
 * puff   the groove goes on, with that same hiss over its first bar
 * windy  no kick, no bass: pads, and a hiss that wanders and never goes away
 * haze   the groove goes on, under a hiss that stays as it is
 * air    no kick, no bass: pads under that same hiss
 * breeze no kick, no bass: pads, and a hiss that comes and goes for 10 bars and then sinks
 * shine  the groove goes on, with a little more hiss than before
 * hush   next to nothing
 */
export type Sound = 'drums' | 'full' | 'lean' | 'most' | 'half' | 'fade' | 'pads' | 'hum' | 'perc' | 'rise' | 'roll' | 'lift' | 'surge' | 'swell' | 'crash' | 'splash' | 'gust' | 'puff' | 'windy' | 'haze' | 'air' | 'breeze' | 'shine' | 'hush';
export type Section = [sound: Sound, bars: number];

export interface Options {
  bpm?: number;
  /** Beats before the first downbeat. */
  pickup?: number;
  /** Where the first beat of the grid lies. */
  firstMs?: number;
  /** How far the sound lies behind the grid, in beats (a grid that is off by half a beat). */
  soundLate?: number;
  /** Bars of silence after the last section. */
  tail?: number;
  /** The phrases rekordbox would write, as [label, bars]; null: the track has none. */
  phrases?: [kind: string, bars: number][] | null;
  mood?: 'high' | 'mid' | 'low';
  /** false: the deck gave no waveform. */
  wave?: boolean;
  /** Where a voice sings, as [first bar, bars]. */
  voice?: [number, number][];
}

const PER_SECOND = 150;

export function madeUp(sections: Section[], o: Options = {}): TrackAnalysis {
  const bpm = o.bpm || 138, pickup = o.pickup || 0, firstMs = o.firstMs === undefined ? 40 : o.firstMs;
  const beatMs = 60000 / bpm;
  const bars = sections.reduce((n, s) => n + s[1], 0) + (o.tail || 0);
  const count = pickup + bars * 4;
  const beats: TrackAnalysis['beats'] = [];
  for (let i = 0; i < count; i++) beats.push({ ms: Math.round(firstMs + i * beatMs), bar: (((i - pickup) % 4 + 4) % 4 + 1) as 1 | 2 | 3 | 4 });
  const durationSec = (firstMs + count * beatMs) / 1000;

  const n = Math.ceil(durationSec * PER_SECOND);
  const low = new Uint8Array(n), mid = new Uint8Array(n), high = new Uint8Array(n);
  const at: { sound: Sound; bar: number; of: number }[] = [];
  for (const [sound, len] of sections) for (let i = 0; i < len; i++) at.push({ sound, bar: i, of: len });
  for (let i = 0; i < n; i++) {
    const beat = (i / PER_SECOND * 1000 - firstMs) / beatMs - pickup - (o.soundLate || 0);
    const s = at[Math.max(0, Math.floor(beat / 4))];
    if (!s) continue;
    const ph = beat - Math.floor(beat), off = (ph + 0.5) % 1;
    const up = (s.bar + (beat / 4 - Math.floor(beat / 4))) / s.of; // 0..1 through the section
    const kick = Math.exp(-ph * 2.2), click = Math.exp(-ph * 9), hat = Math.exp(-off * 7);
    const wob = Math.sin(i * 0.37) * 3 + Math.sin(i * 0.051) * 4; // nothing real is level
    const roll = Math.exp(-(beat * 4 - Math.floor(beat * 4)) * 3); // sixteenths
    let l = 0, m = 0, h = 0;
    if (s.sound === 'drums') { l = 75 * kick; m = 45 * click + 8; h = 30 * hat + 4; }
    else if (s.sound === 'full') { l = 38 + 55 * kick; m = 25 + 45 * click + wob; h = 10 + 50 * hat; }
    else if (s.sound === 'lean') { l = 38 + 55 * kick; m = 8 + 25 * click; h = 3 + 12 * hat; }
    else if (s.sound === 'most') { l = 32 + 48 * kick; m = 12 + 40 * click; h = 6 + 30 * hat; }
    else if (s.sound === 'fade') { const g = 1 - up; l = g * (38 + 55 * kick); m = g * (25 + 45 * click); h = g * (10 + 50 * hat); }
    else if (s.sound === 'half') { l = 28 + 41 * kick; m = 25 + 40 * click + wob; h = 10 + 40 * hat; }
    else if (s.sound === 'pads') { l = 18 + wob; m = 42 + wob * 1.5; h = 6; }
    else if (s.sound === 'hum') { l = 64 + wob; m = 32 + wob; h = 4; }
    else if (s.sound === 'perc') { l = 16 + wob; m = 34 + 20 * (Math.floor(beat) % 2 ? click : 0) + wob; h = 8 + 50 * hat; }
    else if (s.sound === 'rise') { l = 16 + wob; m = 36 + 20 * up + wob; h = 5 + 24 * up; }
    else if (s.sound === 'roll') { l = 55 * kick + 4; m = 30 + 25 * up + 20 * click; h = 15 + 45 * up * roll; }
    else if (s.sound === 'lift') { l = 38 + 55 * kick; m = 25 + 45 * click + wob; h = 10 + 50 * hat + 16 * up; }
    else if (s.sound === 'surge') { l = 14 + 18 * kick + wob; m = 40 + 20 * up + wob; h = 50 + 45 * up + 10 * hat; }
    else if (s.sound === 'swell') { l = 14 + wob; m = 38 + 6 * up + wob; h = 18 + 5 * up; }
    else if (s.sound === 'splash') { l = 14 + wob; m = 36 + wob; h = 18 - 9 * up; }
    else if (s.sound === 'crash') { l = 14 + wob; m = 36 + wob; h = 34 - 17 * up; }
    else if (s.sound === 'gust') { l = 14 + wob; m = 36 + wob; h = s.bar === 2 ? 80 : s.bar === 3 ? 16 : 6; }
    else if (s.sound === 'puff') { l = 38 + 55 * kick; m = 25 + 45 * click + wob; h = 10 + 50 * hat + (s.bar === 0 ? 60 : 6); }
    else if (s.sound === 'windy') { l = 14 + wob; m = 36 + wob; h = 44 + 6 * Math.sin(2.1 * s.bar); }
    else if (s.sound === 'haze') { l = 38 + 55 * kick; m = 25 + 45 * click + wob; h = 26 + 40 * hat; }
    else if (s.sound === 'shine') { l = 38 + 55 * kick; m = 25 + 45 * click + wob; h = 15 + 47 * hat; }
    else if (s.sound === 'breeze') { l = 14 + wob; m = 36 + wob; h = [30, 22, 26, 16, 24, 16, 30, 28, 30, 26][s.bar] || 12; }
    else if (s.sound === 'air') { l = 18 + wob; m = 42 + wob * 1.5; h = 26; }
    else { l = 2; m = 4; h = 1; }
    low[i] = Math.max(0, Math.min(127, l)); mid[i] = Math.max(0, Math.min(127, m)); high[i] = Math.max(0, Math.min(127, h));
  }

  let phrases: TrackAnalysis['phrases'] = null;
  if (o.phrases) {
    let bar = 0;
    const items = o.phrases.map(([kind, len]) => { const p = { beat: pickup + bar * 4, kind, fill: false }; bar += len; return p; });
    phrases = { mood: o.mood || 'high', items, endBeat: Math.min(count, pickup + bar * 4) };
  }
  let vocal: TrackAnalysis['vocal'] = null;
  if (o.voice) {
    const perSecond = 21.5, values = new Uint8Array(Math.ceil(durationSec * perSecond));
    for (const [from, len] of o.voice) {
      const a = (firstMs + (pickup + (from - 1) * 4) * beatMs) / 1000, b = a + len * 4 * beatMs / 1000;
      for (let i = Math.ceil(a * perSecond); i < b * perSecond && i < values.length; i++) values[i] = 4;
    }
    vocal = { values, perSecond };
  }
  const title = 'Made-up track', artist = 'Nobody';
  return {
    id: `${title}|${artist}|${Math.round(durationSec)}`, title, artist, durationSec, bpm, beats,
    wave: o.wave === false ? null : { low, mid, high, perSecond: PER_SECOND }, phrases, vocal,
  };
}

/** What rekordbox would label these sections if it were perfect (its labels of the high mood, with their numbers). */
export function phrasesOf(sections: Section[]): [string, number][] {
  const name: Record<Sound, string> = { drums: 'Intro 1', full: 'Chorus 1', lean: 'Up 1', most: 'Up 1', half: 'Up 3', fade: 'Outro 2', pads: 'Down', hum: 'Down', perc: 'Down', rise: 'Up 1', roll: 'Up 3', lift: 'Chorus 1', surge: 'Down', swell: 'Down', crash: 'Down', splash: 'Down', gust: 'Down', puff: 'Chorus 1', windy: 'Down', haze: 'Chorus 1', air: 'Down', breeze: 'Down', shine: 'Chorus 1', hush: 'Down' };
  const out: [string, number][] = [];
  sections.forEach(([sound, bars], i) => {
    if (bars < 4 && out.length) out[out.length - 1][1] += bars; // a fill has no phrase of its own
    else out.push([sound === 'drums' && i > 0 ? 'Outro 1' : name[sound], bars]);
  });
  return out;
}
