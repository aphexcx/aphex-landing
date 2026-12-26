// Every scene the page builds (main.ts), made once: for a test of what holds for all of them.
import { logoSdfTexture, logoTexture } from '../src/visualizer/logo';
import { Scene, U } from '../src/visualizer/scene';
import { blackHole } from '../src/visualizer/scenes/black-hole';
import { Chamber } from '../src/visualizer/scenes/chamber';
import { chillwavePlanet } from '../src/visualizer/scenes/chillwave-planet';
import { Hero } from '../src/visualizer/scenes/chrome';
import { CyberFuji } from '../src/visualizer/scenes/cyber-fuji';
import { DancingCubes } from '../src/visualizer/scenes/dancing-cubes';
import { Flythrough } from '../src/visualizer/scenes/flythrough';
import { fractalPyramid } from '../src/visualizer/scenes/fractal-pyramid';
import { Galaxy } from '../src/visualizer/scenes/galaxy';
import { horizon } from '../src/visualizer/scenes/horizon';
import { IsoCity } from '../src/visualizer/scenes/iso-city';
import { lattice } from '../src/visualizer/scenes/lattice';
import { Letters } from '../src/visualizer/scenes/letters';
import { liquidMetal } from '../src/visualizer/scenes/liquid-metal';
import { tunnel } from '../src/visualizer/scenes/logo-tunnel';
import { Machine } from '../src/visualizer/scenes/machine';
import { WireEcho } from '../src/visualizer/scenes/neon-echo';
import { nixie } from '../src/visualizer/scenes/nixie';
import { Particles } from '../src/visualizer/scenes/particles';
import { RainWindow } from '../src/visualizer/scenes/rain-window';
import { Shaderlamp } from '../src/visualizer/scenes/shaderlamp';
import { Sign } from '../src/visualizer/scenes/sign';
import { Solines } from '../src/visualizer/scenes/solines';
import { infiniteZoom } from '../src/visualizer/scenes/zoom-through';

// A canvas that takes every stroke, and is white in its middle: some scenes read the word's own pixels as they are built
function word(_x: number, _y: number, w: number, h: number): object {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = Math.floor(h * 0.3); y < h * 0.7; y++) data.fill(255, (y * w + Math.floor(w * 0.1)) * 4, (y * w + Math.floor(w * 0.9)) * 4);
  return { data, width: w, height: h };
}
const g = globalThis as unknown as { document?: unknown };
if (!g.document) g.document = {
  createElement: function () {
    const c = { width: 1, height: 1, style: {}, getContext: function (): object { return pen; } };
    const pen: object = new Proxy({}, {
      get: function (_, k) { return k === 'getImageData' ? word : function () { return pen; }; },
      set: function () { return true; },
    });
    return c;
  },
};
U.uLogo.value = logoTexture();
U.uSdf.value = logoSdfTexture();

const BUILD: Array<() => Scene> = [
  function () { return new Galaxy(); }, function () { return new Machine(); }, function () { return new Chamber(); }, lattice, function () { return new Flythrough(); }, tunnel, function () { return new Hero(); },
  function () { return new Particles(); }, infiniteZoom, function () { return new WireEcho(); }, horizon, function () { return new Letters(); }, blackHole, function () { return new IsoCity(); }, nixie, chillwavePlanet,
  function () { return new Solines(); }, function () { return new Shaderlamp(); }, fractalPyramid, function () { return new CyberFuji(); }, function () { return new DancingCubes(); }, liquidMetal, function () { return new Sign(); },
  function () { return new RainWindow(); },
];
export const SCENES: Scene[] = BUILD.map(function (b) { return b(); });
