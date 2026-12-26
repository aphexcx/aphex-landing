// Where the words of the shows stand, letter by letter: the largest there are, and the ones that reach furthest into a corner of
// the picture, at 1920 by 1080 and at 1920 by 1200. For the table in hints.test.ts: a hint covers no letter of the scene under it.
//
// Measured on 2026-12-26 on pictures of the scenes at both shapes, each drawn with its word and without on its own track's drops
// and peaks (the pictures of pull request 226's fix): the plate the letters stand on (LETTERS, logo.ts) laid over the word, its
// four corners from the upper left one clockwise, in heights of the picture from its middle. Good to about a hundredth.
// Not in here: what flies by (Flythrough's word as we pass through it, Zoom Through's small ones), mirrored words, flames.

import { LETTERS } from '../src/visualizer/logo';

type P = [number, number];
type Plate = [P, P, P, P];
/** Its plate at every shape, or at 16 to 9 and at 16 to 10. */
const PLATES: { [word: string]: Plate | { wide: Plate; narrow: Plate } } = {
  'Cyber Fuji, its first drop': [[-0.650, 0.380], [0.634, 0.379], [0.674, 0.104], [-0.691, 0.099]],
  'Cyber Fuji, its second peak': [[-0.598, 0.310], [0.772, 0.375], [0.751, 0.065], [-0.564, 0.003]],
  'Solines, its first drop': [[-0.780, 0.334], [0.827, 0.418], [0.752, 0.088], [-0.690, 0.031]],
  'Solines, its second drop': [[-0.804, 0.326], [0.853, 0.440], [0.768, 0.094], [-0.707, 0.014]],
  'Solines, its second peak': [[-0.849, 0.487], [0.784, 0.243], [0.685, -0.059], [-0.827, 0.138]],
  'Solines, its second peak two beats later': [[-0.937, 0.435], [0.720, 0.274], [0.640, -0.024], [-0.874, 0.072]],
  'Nixie, its second drop': { wide: [[-0.835, 0.333], [0.832, 0.332], [0.846, -0.004], [-0.845, -0.004]], narrow: [[-0.752, 0.299], [0.749, 0.298], [0.762, -0.004], [-0.761, -0.004]] },
  'Horizon, its first drop': [[-0.762, -0.059], [0.748, -0.066], [0.795, -0.400], [-0.816, -0.392]],
  'Horizon, its second drop': [[-0.758, -0.075], [0.747, -0.051], [0.812, -0.373], [-0.802, -0.404]],
  'Horizon, its first peak from the 48th beat': [[-0.523, -0.254], [0.509, -0.260], [0.530, -0.477], [-0.540, -0.471]],
  'Horizon, its second peak from the 120th beat': [[-0.533, -0.265], [0.508, -0.276], [0.519, -0.498], [-0.548, -0.490]],
  'Logo Tunnel, its peak, where it leans most': { wide: [[-0.672, -0.073], [0.520, 0.310], [0.726, 0.130], [-0.635, -0.341]], narrow: [[-0.604, -0.050], [0.450, 0.283], [0.650, 0.106], [-0.649, -0.352]] },
  'Galaxy, its drop': { wide: [[-0.883, 0.172], [0.879, 0.170], [0.882, -0.171], [-0.888, -0.172]], narrow: [[-0.799, 0.165], [0.790, 0.164], [0.788, -0.160], [-0.795, -0.162]] },
  'Particles, its drop': { wide: [[-0.880, 0.130], [0.880, 0.130], [0.880, -0.210], [-0.880, -0.210]], narrow: [[-0.790, 0.127], [0.793, 0.127], [0.793, -0.207], [-0.790, -0.207]] },
  'Zoom Through, its first peak': { wide: [[-0.862, 0.195], [0.787, 0.137], [0.751, -0.192], [-0.850, -0.126]], narrow: [[-0.772, 0.176], [0.702, 0.124], [0.677, -0.174], [-0.770, -0.114]] },
  'Dancing Cubes, its first drop': { wide: [[-0.827, 0.163], [0.756, 0.152], [0.748, -0.149], [-0.814, -0.162]], narrow: [[-0.738, 0.143], [0.671, 0.136], [0.669, -0.136], [-0.731, -0.151]] },
};

/** One letter of a word as it stands in the picture: its bars, each with its corners in heights of the picture from its middle. */
export interface Letter { word: string; letter: string; bars: P[][] }

/** The letters of all these words on a screen `wide` heights to each side of its middle. */
export function letters(wide: number): Letter[] {
  const out: Letter[] = [];
  for (const word of Object.keys(PLATES)) {
    const q = PLATES[word], [a, b, c, d] = Array.isArray(q) ? q : wide > 0.85 ? q.wide : q.narrow;
    // the plate as a flat thing seen from anywhere: where (u, v), 0 to 1 across it and down, stands
    const sx = a[0] - b[0] + c[0] - d[0], sy = a[1] - b[1] + c[1] - d[1], x1 = b[0] - c[0], x2 = d[0] - c[0], y1 = b[1] - c[1], y2 = d[1] - c[1], n = x1 * y2 - x2 * y1, g = (sx * y2 - x2 * sy) / n, h = (x1 * sy - sx * y1) / n;
    const at = function (p: number[]): P {
      const u = (p[0] - 1) / 1198, v = (p[1] - 30) / 240, w = g * u + h * v + 1;
      return [((b[0] - a[0] + g * b[0]) * u + (d[0] - a[0] + h * d[0]) * v + a[0]) / w, ((b[1] - a[1] + g * b[1]) * u + (d[1] - a[1] + h * d[1]) * v + a[1]) / w];
    };
    LETTERS.forEach(function (bars, i) { out.push({ word, letter: 'APHEX'[i], bars: bars.map(function (b) { return b.map(at); }) }); });
  }
  return out;
}
