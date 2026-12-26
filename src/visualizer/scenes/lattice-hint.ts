// Lattice's hint over another scene (Scene.hint, hints.ts): the Earth rises into the foot of the picture. Its lit edge comes
// up from below, a slim piece of the real planet at night with Italy in its own lights; on its left the sun is about to
// rise; small ships set off along the edge, on a bar line of its own track. As it leaves, the sun goes and the Earth sinks.
//
// The sea takes its light from the picture behind, and the lamps and the air take the colours of the show on the screen.

import * as THREE from 'three';
import { hintQuad } from '../hints';
import { Hint, HintFrame } from '../scene';
import { earthUnder, GLOBE, GLSL_EARTH } from './lattice-earth';

/** How high we are over the ground (the scene's units), and where: this many km before the maps' middle, so that Italy lies under the edge. */
const ALTITUDE = 300, BEFORE = 1780;
/** Ships at once; beats one needs from end to end, and beats of rest between two of them. */
const SHIPS = 2, WAY = 14, REST = 7;

const EDGE_FS = GLSL_EARTH + /* glsl */ `
uniform vec4 uRise;     // how high the edge stands (in heights of the picture, from its foot), how much of all there is, the sun, the ships' size
uniform vec4 uShip[${SHIPS}];   // round the edge (radians), over it, light, which way (1 or -1)
const float PR = ${GLOBE.toFixed(1)}, D = ${(GLOBE + ALTITUDE).toFixed(1)}, DIP = ${Math.acos(GLOBE / (GLOBE + ALTITUDE)).toFixed(6)};
vec3 hueOf(vec3 c) { return c / max(max(c.r, max(c.g, c.b)), 0.02); }
void main() {
  float y = vUv.y - uRise.x, x = (vUv.x - 0.5) * uHintRes.x / uHintRes.y;
  gl_FragColor = vec4(0.0);
  if (y > 0.16 || uRise.y <= 0.0) return;
  vec3 r = unit(vec3(x, y, -1.15));
  vec3 rd = vec3(r.x, r.y * cos(DIP) + r.z * sin(DIP), r.z * cos(DIP) - r.y * sin(DIP));   // the middle of the edge is straight ahead
  float ca = -rd.y, b = D * length(rd.xz), over = b - PR;         // how high over the ground the ray passes
  float px = max(fwidth(over), 1e-3), solid = 1.0 - smoothstep(-px, px, over);
  float t = D * ca - sqrt(max(-over * (PR + b), 0.0));
  vec2 at = onMaps(uEarth * ((rd * t + vec3(0.0, D, 0.0)) / PR)), dx = 1.4 * dFdx(at), dy = 1.4 * dFdy(at);
  float window = 1.0 - smoothstep(0.02, 0.16, y);
  vec3 A = mix(hueOf(uHintA), vec3(1.0), 0.25), B = hueOf(uHintB);
  float az = atan(rd.x, -rd.z), dawn = exp(-abs(az + 0.62) * 2.2);
  // the night side: sea and land in the light of the picture behind, the lamps of the cities
  float lim = max(-over, 0.0), clear = 1.0 - exp(-lim / 40.0), land = textureGrad(uLand, at, dx, dy).r;
  vec3 show = behind(vec2(vUv.x, uRise.x + 0.10 - 1.5 * y), 6.0);
  vec3 ground = show * (0.035 + 0.08 * (1.0 - clear)) + (0.05 * A + 0.10 * show) * land * clear;
  float lamp = shine(at, dx, dy);
  ground += mix(B, A, 0.15 + 0.75 * smoothstep(0.03, 0.4, lamp)) * lamp * clear * 1.7;
  // the thin air on its edge, brightest where the sun comes up
  float air = over > 0.0 ? 0.36 * exp(-over / 10.0) + 0.022 * exp(-over / 45.0) : 0.36 * exp(over / 7.0) + 0.05 * exp(over / 45.0);
  vec3 light = mix(B, A, 0.35) * air * (0.25 + 0.75 * dawn);
  float up = -DIP + 0.004;
  float sun = max(dot(rd, vec3(sin(-0.62) * cos(up), sin(up), -cos(0.62) * cos(up))), 0.0);
  light += A * uRise.z * (1.0 - 0.85 * solid) * (pow(sun, 9000.0) * 1.6 + pow(sun, 700.0) * 0.16 + pow(sun, 120.0) * 0.022);
  // the ships, and the light behind each
  for (int i = 0; i < ${SHIPS}; i++) {
    float back = (uShip[i].x - az) * uShip[i].w * D, off = over - uShip[i].y, w = max(uRise.w, 1.5 * px);
    float trail = back > 0.0 ? exp(-back / 130.0) * exp(-off * off / (w * w * 0.35)) : 0.0;
    light += (mix(B, A, exp(-back * back / (w * w * 9.0))) * trail * 0.7 + A * 1.4 * exp(-(back * back + off * off) / (w * w))) * uShip[i].z;
  }
  gl_FragColor = vec4(ground * solid + light * window, solid) * uRise.y;
}`;

function c01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
function ease(a: number, b: number, x: number): number { const t = c01((x - a) / (b - a)); return t * t * (3 - 2 * t); }

export class LatticeHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uRise = { value: new THREE.Vector4() };
  private uShip = { value: Array.from({ length: SHIPS }, () => new THREE.Vector4(0, 0, 0, 1)) };
  private uEarth = { value: new THREE.Matrix3() };
  private from = new Array<number>(SHIPS).fill(NaN);  // the beat of its own track each ship set off at; none is on its way
  private calm = 0;                                   // beats of rest before the next one
  private turn = 0;                                   // how many have set off
  private kick = 0;

  /** `maps`: the scene's own uLights, uLand and uStreets. */
  constructor(maps: Record<string, THREE.IUniform>) {
    this.scene.add(hintQuad(EDGE_FS, { uLights: maps.uLights, uLand: maps.uLand, uStreets: maps.uStreets, uEarth: this.uEarth, uRise: this.uRise, uShip: this.uShip }));
    this.enter();
  }

  enter(): void {
    this.from.fill(NaN); this.calm = 2; this.turn = 0; this.kick = 0;
    this.uShip.value.forEach(function (s) { s.set(0, 0, 0, 1); });
  }

  update(h: HintFrame): void {
    const own = h.own, near = 1 - Math.exp(-h.dt * 3);
    this.kick += ((own.onKick ? 1 : 0) - this.kick) * (own.onKick ? 0.5 : 1 - Math.exp(-h.dt * 5));
    const high = ease(0, 0.9, h.level);
    this.uRise.value.set(-0.03 + 0.165 * high, ease(0, 0.12, h.level), ease(0.35, 1, h.level) * (1 + 0.25 * this.kick), 5.5);
    earthUnder(-BEFORE + 2 * h.t, this.uEarth.value);

    // a ship sets off on a bar line of its own track, now from the left, now from the right
    this.calm -= h.dt * own.bpm / 60;
    if (own.onBar && this.calm <= 0 && h.level > 0.3) {
      const free = this.from.findIndex((b, i) => !(b === b) && this.uShip.value[i].z < 0.02);
      if (free >= 0) {
        this.from[free] = own.beatPos; this.calm = REST;
        this.uShip.value[free].set(0, 0, 0, this.turn++ % 2 ? -1 : 1);
      }
    }
    for (let i = 0; i < SHIPS; i++) {
      const s = this.uShip.value[i], u = (own.beatPos - this.from[i]) / WAY, flies = u >= 0 && u <= 1;
      if (flies) { s.x = s.w * (-0.85 + 1.7 * u); s.y = 14 + 110 * u; } else this.from[i] = NaN;   // (its track jumped, or it is there: it goes out where it is)
      s.z += ((flies ? ease(0, 0.12, u) * (1 - ease(0.75, 1, u)) * ease(0.2, 0.6, h.level) : 0) - s.z) * near;
    }
  }
}
