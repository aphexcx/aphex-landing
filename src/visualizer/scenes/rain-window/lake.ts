// The lake: it shows the sky and the far shore (the mirror sheet, sky.ts) as the wind breaks them, the sun's road, the rain.

import * as THREE from 'three';
import { Kit, LAKE, mat, mesh, Now, Part } from './contract';

const LAKE_VS = /* glsl */ `
varying vec3 vP;
void main() { vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const LAKE_FS = /* glsl */ `
uniform sampler2D uMirror;
uniform vec4 uWater;   // how rough, the ring a kick makes (its age in beats, its strength), how the sun glitters
varying vec3 vP;
void main() {
  vec3 d = vP - uStand;
  vec2 q = d.xy / max(-d.z, 0.01);
  float z = -d.z / 2.9, t = uAir.z, day = uSky.x;       // (in heights of the eye, as the waves were made)
  vec2 w = vec2(d.x / 2.9, z);
  float n1 = fbm(w * vec2(1.3, 0.55) + vec2(t * 0.25, t * 0.5)), n2 = vnoise(w * vec2(5.0, 1.9) + vec2(-t * 0.6, t * 1.1));
  float n3 = vnoise(w * vec2(17.0, 5.0) + vec2(t * 0.9, -t * 1.7));
  float wob = (n1 - 0.5) * 0.9 + (n2 - 0.5) * 0.45 + (n3 - 0.5) * 0.25 * uWater.x;
  float ring = uWater.z * exp(-sq((length(w * vec2(0.8, 1.0) - vec2(uSunAt.x * 14.0, 16.0)) - uWater.y * 7.0) * 0.55));
  vec2 r = vec2(q.x + wob * 0.012 * uWater.x, max(-q.y * 0.9 + 0.006 + (wob * 0.055 + ring * 0.03) * (0.25 + uWater.x) * min(1.0, 14.0 / z), 0.0005));
  vec3 col = textureLod(uMirror, vec2(r.x / 2.72 + 0.5, r.y + 0.02), 1.0).rgb * mix(0.62, 0.8, day) + uZenith * 0.10 * (n1 - 0.3);
  float road = exp(-abs(q.x - uSunAt.x) * mix(9.0, 5.0, day)) * smoothstep(0.55, 0.95, n2 * 0.6 + n3 * 0.55);
  col += uSunC * uSunAt.z * road * (0.7 + 1.2 * uWater.w) * smoothstep(0.0, 0.02, -q.y);
  float pits = smoothstep(0.80, 1.0, hash21(floor(w * vec2(34.0, 13.0)) + floor(t * 9.0)));
  col += (0.06 + uBolt.z * 0.3) * pits * uAir.x * min(1.0, 9.0 / z) + uBolt.z * vec3(0.05, 0.055, 0.065);
  if (uLamps > 0.01 && q.y > -0.1) for (int i = 0; i < LAMPS; i++) {
    vec3 l = lampAt(i);
    col += lampCol(i) * l.z * 0.20 * exp(-abs(q.x - l.x) * 260.0) * exp(q.y * 26.0) * (0.4 + 0.9 * vnoise(vec2(q.x * 60.0, q.y * 420.0 + t * 3.0)));
  }
  gl_FragColor = vec4(min(col, vec3(24.0)), 1.0);
}`;

export class Lake implements Part {
  uWater = { value: new THREE.Vector4() };
  outside: THREE.Object3D[];
  constructor(kit: Kit, mirror: THREE.Texture) {
    const g = new THREE.PlaneGeometry(12000, 7980);
    g.rotateX(-Math.PI / 2); g.translate(0, LAKE, -4000);
    this.outside = [mesh(g, mat(kit, LAKE_VS, LAKE_FS, { uMirror: { value: mirror }, uWater: this.uWater }), 2)];
  }
  update(n: Now): void { this.uWater.value.set(0.35 + 0.65 * n.look.wind, n.ring, 0.8 * n.intensity * Math.exp(-n.ring * 1.2), Math.min(1, n.f.audio.high)); }
}
