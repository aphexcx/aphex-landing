// The picture on the sill: this same place on its best day, and the two who were there.

import * as THREE from 'three';
import { Kit, mat, merge, mesh, Part, WIN } from './contract';
import { GlassUniforms } from './glass';

// The picture on the sill: this same place on its best day, and two who stand there. It keeps its colours in the gray.
const PICTURE_VS = /* glsl */ `
attribute float aPart; // 0 its wood, 1 the picture
varying vec3 vP, vN, vO;
void main() {
  vP = position; vN = normal; vO = vec3(uv, aPart);
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;
const PICTURE_FS = /* glsl */ `
uniform vec4 uWord;
uniform vec3 uFairSky, uFairHaze, uFairLand;   // the day's own colours, whatever the weather
uniform float uFind;
varying vec3 vP, vN, vO;
/** Someone standing at x, so tall, seen from behind and from far away: a head that leans, shoulders, a coat that widens so far. */
float who(vec2 p, float x, float tall, float lean, float wide) {
  p = (p - vec2(x, 0.20)) / tall;
  float y = clamp(p.y / 0.80, 0.0, 1.0), w = mix(wide, 0.055, smoothstep(0.0, 0.62, y)) + 0.075 * smoothstep(0.55, 0.86, y) * smoothstep(1.02, 0.90, y);
  float head = length((p - vec2(lean, 0.895)) * vec2(1.0, 0.85)) - 0.068;
  return min(head, max(abs(p.x) - w, max(-p.y, p.y - 0.84))) * tall;
}
void main() {
  vec3 n = normalize(vN), sky = mix(vec3(0.07, 0.08, 0.10), uHaze, uSky.x), col;
  float lit = 0.20 + 0.55 * uSky.x + 1.1 * uFind * uWord.w;
  if (vO.z < 0.5) {
    col = vec3(0.34) * (sky * (0.25 + 0.7 * max(n.y, 0.0) + 0.4 * abs(n.x)) + uSunC * uFind * (0.35 + 0.8 * max(n.y, 0.0)) * uWord.w) + uBolt.z * 0.05;
  } else {
    vec2 p = vec2(vO.x * 1.36, vO.y);
    vec3 c = mix(uFairHaze * 1.15, uFairSky * 1.4, smoothstep(0.35, 1.0, p.y));
    c += uSunC * (0.9 * smoothstep(0.075, 0.06, length(p - vec2(0.42, 0.72))) + 0.25 * exp(-length(p - vec2(0.42, 0.72)) * 6.0));
    float hill = 0.42 + 0.07 * sin(p.x * 4.0 + 0.6) + 0.03 * sin(p.x * 11.0);
    c = mix(c, mix(uFairLand, uFairHaze, 0.45), smoothstep(0.014, -0.014, p.y - hill));
    c = mix(c, uFairHaze * (0.9 + 0.3 * sin(p.y * 220.0)), smoothstep(0.014, -0.014, p.y - 0.36));
    float ground = 0.24 + 0.03 * sin(p.x * 3.0 + 2.0);
    c = mix(c, uFairLand * (1.1 + 1.2 * vnoise(p * vec2(70.0, 25.0))), smoothstep(0.014, -0.014, p.y - ground));
    float crown = length((p - vec2(1.02, 0.66)) * vec2(1.0, 1.25)) - 0.165 - 0.05 * fbm(p * 26.0);
    c = mix(c, mix(uFairLand * 1.7, uGlow * 0.8, 0.35 + 0.5 * vnoise(p * 34.0)) * (0.55 + 0.75 * smoothstep(0.50, 0.85, p.y)), smoothstep(0.006, -0.006, crown));
    c = mix(c, uFairLand * 0.18, smoothstep(0.004, -0.004, max(abs(p.x - 1.02) - 0.014, abs(p.y - 0.38) - 0.17)));
    float two = min(min(who(p, 0.700, 0.36, 0.030, 0.085), who(p, 0.785, 0.32, -0.045, 0.17)), max(abs(p.x - 0.742) - 0.03, abs(p.y - 0.355) - 0.006));   // hand in hand
    c = mix(c, vec3(0.012), smoothstep(0.005, -0.005, two));
    c *= 0.86 + 0.20 * vnoise(p * vec2(9.0, 30.0)) - 0.35 * dot(vO.xy - 0.5, vO.xy - 0.5);   // printed, a while ago
    float mat_ = min(min(vO.x, 1.0 - vO.x) * 1.36, min(vO.y, 1.0 - vO.y));
    c = mix(vec3(0.42) * mix(sky * 2.0, vec3(1.0), 0.25), c, smoothstep(0.055, 0.060, mat_));
    col = c * lit + uSunC * uFind * 0.30 * smoothstep(0.35, 0.0, abs(vO.x + vO.y * 0.6 - 0.95)) * uWord.w + uBolt.z * 0.10;   // and the light slides over its glass
  }
  gl_FragColor = vec4(col * (1.0 - uVeil.y), 1.0);
}`;
/** The picture on the sill, leaning back a little: its middle, and half its size. */
export const PICTURE = [-3.05, WIN[2] + 1.0, 1.5], PIC_W = 1.30, PIC_H = 0.96;
function picture(): THREE.BufferGeometry {
  const all: Array<{ g: THREE.BufferGeometry; part: number }> = [];
  const put = function (g: THREE.BufferGeometry, x: number, y: number, z: number, part: number): void { g.translate(x, y, z); g.rotateX(-0.10); g.translate(PICTURE[0], PICTURE[1], PICTURE[2]); all.push({ g, part }); };
  for (const s of [-1, 1]) { put(new THREE.BoxGeometry(0.13, 2 * PIC_H + 0.13, 0.14), s * PIC_W, 0, 0, 0); put(new THREE.BoxGeometry(2 * PIC_W, 0.13, 0.14), 0, s * PIC_H, 0, 0); }
  put(new THREE.PlaneGeometry(2 * PIC_W, 2 * PIC_H), 0, 0, 0.02, 1);
  return merge(all);
}

export class Photo implements Part {
  uFind = { value: 0 };
  uFairSky = { value: new THREE.Vector3() };
  uFairHaze = { value: new THREE.Vector3() };
  uFairLand = { value: new THREE.Vector3() };
  room: THREE.Object3D[];
  constructor(kit: Kit, glass: GlassUniforms) {
    this.room = [mesh(picture(), mat(kit, PICTURE_VS, PICTURE_FS, { uFairSky: this.uFairSky, uFairHaze: this.uFairHaze, uFairLand: this.uFairLand, uFind: this.uFind, uWord: glass.uWord }), 1)];
  }
}
