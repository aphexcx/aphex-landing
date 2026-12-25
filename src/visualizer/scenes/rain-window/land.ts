// Our side of the lake: the ground, the grass and the flowers, the stones at the water, the pier.

import * as THREE from 'three';
import { groundAt, Kit, mat, mesh, Part } from './contract';

const GROUND_VS = /* glsl */ `
varying vec3 vP, vN;
void main() { vP = position; vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const GROUND_FS = /* glsl */ `
uniform sampler2D uGround;
varying vec3 vP, vN;
void main() {
  vec3 v = unit(uStand - vP), base = texture2D(uGround, vP.xz * 0.35).rgb;
  gl_FragColor = vec4(hazed(lit(mix(base, uLand * 0.6, 0.5), unit(vN), v, 0.9, 0.8, 0.0, shadeAt(vP)), vP), 1.0);
}`;
/** The ground as a mesh: x -40..40, from the house to where it is deep under the lake. */
function ground(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(80, 40, 160, 120);
  g.rotateX(-Math.PI / 2); g.translate(0, 0, -20);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setY(i, groundAt(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  return g;
}
export class Land implements Part {
  outside: THREE.Object3D[];
  constructor(kit: Kit) {
    this.outside = [mesh(ground(), mat(kit, GROUND_VS, GROUND_FS, { uGround: { value: kit.stock.picture('ground.webp', { repeat: true, colour: true }) } }), 3)];
  }
}

/** (Stand-in until the grass is in.) */
export function meadow(): number[][] { return []; }
