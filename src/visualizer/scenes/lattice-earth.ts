// The Earth at night as Lattice and its hint draw it: NASA's maps (live/lattice/, see the CREDITS.md there), one flat map
// round one place, and how to read them.

import * as THREE from 'three';

/** The planet's radius in the scene's units; so a unit is EARTH / GLOBE kilometres. */
export const GLOBE = 2400;
const EARTH = 6371;
/** The maps reach HALF km from their middle to each side. Up to CORE km distances on them are true, farther out drawn together, so that all we see is on them. */
const HALF = 1536, CORE = 1000;
/** The picture of a town's streets comes round again after this many km. */
const STREETS = 56;
/** The course flown over the maps' middle, by the compass. */
const COURSE = 145 * Math.PI / 180;

export const GLSL_EARTH = /* glsl */ `
uniform sampler2D uLights, uLand, uStreets; // the Earth's lamps at night, its land in December, how a town's light falls into streets (1/8 on the average)
uniform mat3 uEarth;    // from the station's directions to the maps': x east, y up, z south at their middle
/** The place on the maps of a point on the ground, given from the Earth's middle (length 1) as the maps lie. */
vec2 onMaps(vec3 g) {
  float off = length(g.xz), km = atan(off, g.y) * ${EARTH.toFixed(1)};
  km = min(km, ${CORE.toFixed(1)} + ${(HALF - CORE).toFixed(1)} * (1.0 - exp(-max(km - ${CORE.toFixed(1)}, 0.0) / ${(HALF - CORE).toFixed(1)})));
  return 0.5 + g.xz * (off > 1e-5 ? km / off : ${EARTH.toFixed(1)}) / ${(2 * HALF).toFixed(1)};
}
/** The light of the lamps there; dx, dy: how far apart two pixels read the maps. */
float shine(vec2 at, vec2 dx, vec2 dy) {
  float lamp = textureGrad(uLights, at, dx, dy).r;
  lamp *= 8.0 * textureGrad(uStreets, at * ${(2 * HALF / STREETS).toFixed(4)}, dx * ${(2 * HALF / STREETS).toFixed(4)}, dy * ${(2 * HALF / STREETS).toFixed(4)}).r;
  float about = textureGrad(uLights, at, 14.0 * dx, 14.0 * dy).r;  // the light in the air round a city
  return 1.35 * pow(lamp, 1.25) / (1.0 + 1.1 * lamp) + 0.13 * about;
}
`;

/** uEarth for a station `km` past the maps' middle on their course: from the world's directions (-z is where it flies) to the maps' own. */
export function earthUnder(km: number, out: THREE.Matrix3): void {
  const a = km / EARTH, ca = Math.cos(a), sa = Math.sin(a), e = Math.sin(COURSE), s = -Math.cos(COURSE);
  // its right, up and back, each as east, up, south at the maps' middle
  out.set(-s, e * sa, -e * ca, 0, ca, sa, e, s * sa, -s * ca);
}
