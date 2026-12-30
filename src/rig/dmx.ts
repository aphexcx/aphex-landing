// From the values on the DMX line to what a light does, through its profile: the names of its channels, in order.

import { Fixture, Profile, Rig } from './rig';

/** The values on the line, by channel from 1; what is not there is 0. */
export type Values = { [channel: string]: number };
/** Red, green and blue as amounts of light (1: that colour's LEDs full on; the white ones add to all three), and where a head is turned, in degrees from the middle of its way (null: nobody knows). */
export interface Light { r: number; g: number; b: number; pan: number | null; tilt: number | null }
export const DARK: Light = { r: 0, g: 0, b: 0, pan: null, tilt: null };

const COLOUR: { [channel: string]: [number, number, number] } = {
  red: [1, 0, 0], green: [0, 1, 0], blue: [0, 0, 1], white: [1, 1, 1], amber: [1, 0.55, 0], uv: [0.35, 0, 1],
};
/** Degrees a head turns from 0 to 255, unless its profile says otherwise. */
const RANGE = { pan: 540, tilt: 180 };

export function lightOf(f: Fixture, profile: Profile | undefined, values: Values): Light {
  const out = { r: 0, g: 0, b: 0, pan: null as number | null, tilt: null as number | null };
  if (!profile) return out;
  const names = profile.channels;
  const at = function (i: number): number { return i < 0 ? 0 : Math.min(255, Math.max(0, values[f.address + i] || 0)); };
  names.forEach(function (n, i) {
    const c = COLOUR[n], v = at(i) / 255;
    if (c) { out.r += c[0] * v; out.g += c[1] * v; out.b += c[2] * v; }
  });
  const dim = names.indexOf('dimmer') >= 0 ? at(names.indexOf('dimmer')) / 255 : 1;
  out.r *= dim; out.g *= dim; out.b *= dim;
  const turn = function (what: 'pan' | 'tilt', range: number): number | null {
    if (names.indexOf(what) < 0) return null;
    const way = at(names.indexOf(what)), fine = names.indexOf(what + '-fine');
    return ((fine < 0 ? way / 255 : (way * 256 + at(fine)) / 65535) - 0.5) * range;
  };
  out.pan = turn('pan', profile.panRange || RANGE.pan);
  out.tilt = turn('tilt', profile.tiltRange || RANGE.tilt);
  return out;
}

export function lightsOf(rig: Rig, values: Values): Map<string, Light> {
  return new Map(rig.fixtures.map(function (f): [string, Light] { return [f.id, lightOf(f, rig.profiles[f.profile], values)]; }));
}
