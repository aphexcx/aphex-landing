// The room on our side of the glass: the window's wood, the sill, the curtains, the cups. What the sun lays on the sill comes
// through the glass (GLASS): the panes, and the word in light.

import * as THREE from 'three';
import { BAR, Kit, lerp, mat, merge, mesh, Now, OVER, Part, POST, WIN } from './contract';
import { GLASS, GlassUniforms } from './glass';

// The wood: the frame, the posts, the casements, the sill
const WOOD_VS = /* glsl */ `
attribute float aPart; // 0 fixed, -1 the left casement, 1 the right one
uniform float uOpen;
varying vec3 vP, vN, vO;
void main() {
  vec3 p = position, n = normal;
  if (abs(aPart) > 0.5) {
    float a = aPart * uOpen * 1.25, c = cos(a), s = sin(a), hx = aPart * WIN.y;
    p.x -= hx;
    p = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
    n = vec3(c * n.x - s * n.z, n.y, s * n.x + c * n.z);
    p.x += hx;
  }
  vP = p; vN = n; vO = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const WOOD_FS = /* glsl */ `
varying vec3 vP, vN, vO;
void main() {
  vec3 n = normalize(vN), v = normalize(uEye - vP);
  float grain = 0.75 + 0.35 * vnoise(vec2(vO.x * 1.2 + vO.z * 2.0, vO.y * 1.2 + vO.z * 9.0) * vec2(3.0, 9.0));
  vec3 base = mix(mix(vec3(0.30), uHaze, 0.25), vec3(0.56, 0.38, 0.23), uSky.x) * grain;
  float day = uSky.x, front = max(n.z, 0.0), out_ = max(-n.z, 0.0), up = max(n.y, 0.0);
  // the sky's light comes in from outside: it lies on what faces the window and on the sill, less far into the room
  vec3 sky = mix(vec3(0.10, 0.12, 0.145), uHaze * 0.9, day);
  vec3 col = base * sky * (0.10 + 0.9 * out_ + up * 1.1 / (1.0 + 0.3 * max(vP.z, 0.0)) + 0.5 * abs(n.x));
  col += base * uBolt.z * (0.7 * up + 0.4 * abs(n.x));
  // the sun through the glass: the panes and the word lie on the sill
  if (uSunAt.z > 0.01 && up > 0.5) {
    vec2 g = vP.xy + vec2(uSunAt.x, 1.55) * max(vP.z, 0.0);
    float w = wordMask(g) * uWord.y, l = paneAt(g) * mix(mix(0.5, 0.16, mistAt(g)), 1.1 + 0.5 * uWord.z, w);
    col += base * uSunC * uSunAt.z * l * 1.5 * uWord.w;
    col += uSunC * uSunAt.z * l * 0.25 * pow(1.0 - max(dot(n, v), 0.0), 3.0);
  }
  col += uSunC * uSunAt.z * front * base * 0.05 * uWord.w;
  gl_FragColor = vec4(col * (1.0 - uVeil.y), 1.0);
}`;

// Two cups on the sill, warm again by the end: the clay (aPart 0), the tea (1) and the steam (2)
const CUP_VS = /* glsl */ `
attribute float aPart;
varying vec3 vP, vN, vO;
void main() {
  vP = position; vN = normal; vO = vec3(uv, aPart);
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;
const CUP_FS = /* glsl */ `
uniform vec4 uCup, uWord;  // the steam, the ring a kick makes in the tea (its age in beats, its strength), the clock
varying vec3 vP, vN, vO;
void main() {
  vec3 n = normalize(vN), v = normalize(uEye - vP), s = normalize(vec3(uSunAt.xy, -1.0));
  if (!gl_FrontFacing) n = -n;
  float sun = uSunAt.z, a = 1.0;
  vec3 sky = mix(vec3(0.07, 0.08, 0.10), uHaze, uSky.x), col;
  if (vO.z < 0.5) {
    float rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.5);
    col = mix(vec3(0.8), uGlow, 0.35) * (sky * (0.10 + 0.8 * max(-n.z, 0.0) + 0.5 * max(n.y, 0.0) + 0.55 * rim) + uSunC * sun * (0.9 * max(dot(n, s), 0.0) + 0.9 * rim) * uWord.w * 0.6 + uBolt.z * 0.4 * rim);
  } else if (vO.z < 1.5) {
    float r = length(vO.xy - 0.5) * 2.0, w = uCup.z * sin(r * 9.0 - uCup.y * 7.0) * exp(-uCup.y * 1.6);
    col = mix(uGlow, uColB, 0.5) * 0.05 + sky * (0.25 + 0.9 * w) + uSunC * sun * smoothstep(0.75, 1.0, 0.72 + w + 0.25 * vO.y) * 0.9;
  } else {
    // steam: a thin veil that winds upwards
    float up = vO.y, t = uCup.w;
    float bend = (vnoise(vec2(up * 2.2 - t * 0.45, 3.0)) - 0.5) * 1.1 * up + (vnoise(vec2(up * 5.0 - t * 0.8, 9.0)) - 0.5) * 0.35 * up;
    float x = (vO.x - 0.5) * 2.0 - bend, wide = 0.10 + 0.34 * up;
    float veil = exp(-sq(x / wide)) * smoothstep(0.0, 0.10, up) * smoothstep(1.0, 0.35, up) * (0.35 + 0.9 * fbm(vec2(x * 4.0, up * 5.0 - t * 1.1)));
    col = (uHaze * 0.35 + uSunC * sun * 0.40 * uWord.w) * veil * uCup.x;
    a = 0.0;
  }
  gl_FragColor = vec4(col * (1.0 - uVeil.y), a);
}`;

// The curtains: thin cloth, lit by what is behind it
const CLOTH_VS = /* glsl */ `
uniform float uOpen;
varying vec2 vC; varying vec4 vS; varying float vFold;
void main() {
  float side = sign(position.x), u = uv.x, v = uv.y, low = 1.0 - v;   // u: 0 at the wall, 1 at the hem beside the glass
  float puff = (0.10 + uOpen) * low * low * (0.55 + 0.45 * sin(uAir.z * 0.9 + side * 1.3 - low * 2.0));
  float ph = u * 34.0 + 1.2 * sin(v * 2.0 + side) + 0.8 * low * sin(uAir.z * 0.7 + u * 4.0);
  vec3 p = position;
  p.x -= side * puff * (0.4 + 1.1 * u);
  p.z += 0.20 * sin(ph) * (0.6 + 0.5 * low) + puff * 1.4;
  vFold = cos(ph) * 0.5 + 0.5;
  vC = vec2(u, v);
  vS = projectionMatrix * viewMatrix * vec4(p, 1.0);
  gl_Position = vS;
}`;
const CLOTH_FS = /* glsl */ `
uniform sampler2D uView;
uniform vec4 uWord;
varying vec2 vC; varying vec4 vS; varying float vFold;
void main() {
  vec2 scr = vS.xy / max(vS.w, 1e-3) * 0.5 + 0.5;
  vec3 behind = vec3(0.0);
  for (int i = 0; i < 6; i++) behind += textureLod(uView, clamp(vec2(mix(scr.x, 0.5, 0.35), scr.y + (float(i) - 2.5) * 0.05), 0.02, 0.98), 5.0).rgb / 6.0;
  vec3 col = behind * mix(0.22, 0.75, vFold) * mix(0.65, 1.0, uSky.x);
  col += uSunC * uSunAt.z * mix(0.10, 0.22, uSky.x) * vFold * uWord.w * smoothstep(1.2, 0.2, abs(scr.x - 0.5) * 2.0);
  col *= 1.0 + 0.5 * smoothstep(0.985, 1.0, vC.x);
  float a = mix(0.96, 0.72, vFold);
  gl_FragColor = vec4(col * (1.0 - uVeil.y) * a, a);
}`;
/** The window's wood as boxes: middle, size, part (WOOD_VS). */
function wood(): THREE.BufferGeometry {
  const list: number[][] = [], mid = (WIN[2] + WIN[3]) / 2, high = WIN[3] - WIN[2], wide = WIN[1] - WIN[0];
  const box = function (x: number, y: number, z: number, w: number, h: number, d: number, part = 0): void { list.push([x, y, z, w, h, d, part]); };
  // the reveal, the outer frame
  box(WIN[0] - 0.3, mid, 0.1, 0.6, high + 1.2, 1.4); box(WIN[1] + 0.3, mid, 0.1, 0.6, high + 1.2, 1.4);
  box(0, WIN[3] + 0.3, 0.1, wide + 1.2, 0.6, 1.4);
  // the posts and the bar
  for (const s of [-1, 1]) { box(s * POST, mid, 0, 0.34, high, 0.5); box(s * POST, mid, 0.27, 0.16, high, 0.1); }
  box(0, BAR, 0, wide, 0.24, 0.46); box(0, BAR, 0.25, wide, 0.1, 0.08);
  // the casements: a frame each, on its hinge at the outer side
  for (const s of [-1, 1]) {
    const x0 = POST + 0.17, x1 = WIN[1], xm = s * (x0 + x1) / 2, w = x1 - x0, ym = (WIN[2] + BAR - 0.12) / 2, h = BAR - 0.12 - WIN[2];
    box(s * (x0 + 0.11), ym, -0.05, 0.22, h, 0.22, s); box(s * (x1 - 0.11), ym, -0.05, 0.22, h, 0.22, s);
    box(xm, WIN[2] + 0.13, -0.05, w, 0.26, 0.22, s); box(xm, BAR - 0.23, -0.05, w, 0.22, 0.22, s);
  }
  // the sill: a deep board with a round nose
  box(0, WIN[2] - 0.2, 2.1, wide + 2.4, 0.4, 5.2); box(0, WIN[2] - 0.32, 4.75, wide + 2.4, 0.5, 0.2);
  const geos = list.map(function (b) {
    const g = new THREE.BoxGeometry(b[3], b[4], b[5]);
    g.translate(b[0], b[1], b[2]);
    return { g, part: b[6] };
  });
  return merge(geos);
}
/** The cups, one a little behind the other: x, z, how far the handle is turned. */
const CUPS = [[2.55, 1.75, 0.6], [3.55, 1.35, 2.5]];
/** Their clay and tea, and apart from them the steam, which hides nothing. */
function cups(): { china: THREE.BufferGeometry; steam: THREE.BufferGeometry } {
  const steams: Array<{ g: THREE.BufferGeometry; part: number }> = [], all: Array<{ g: THREE.BufferGeometry; part: number }> = [], y = WIN[2];
  const turn = function (points: number[][]): THREE.LatheGeometry { return new THREE.LatheGeometry(points.map(function (q) { return new THREE.Vector2(q[0], q[1]); }), 36); };
  CUPS.forEach(function (c) {
    const put = function (g: THREE.BufferGeometry, part: number): void { g.translate(c[0], y, c[1]); all.push({ g, part }); };
    put(turn([[0, 0.05], [0.24, 0.05], [0.30, 0.09], [0.62, 0.13], [0.64, 0.16], [0.30, 0.13], [0, 0.12]]), 0);   // the saucer, then the cup
    put(turn([[0, 0.14], [0.22, 0.14], [0.31, 0.24], [0.38, 0.48], [0.40, 0.76], [0.375, 0.76], [0.35, 0.5], [0.28, 0.26], [0, 0.2]]), 0);
    const h = new THREE.TorusGeometry(0.17, 0.035, 8, 20, Math.PI * 1.1);
    h.rotateZ(-Math.PI * 0.55); h.translate(0.40, 0.47, 0); h.rotateY(c[2]);
    put(h, 0);
    const tea = new THREE.CircleGeometry(0.36, 32);
    tea.rotateX(-Math.PI / 2); tea.translate(0, 0.66, 0);
    put(tea, 1);
    const steam = new THREE.PlaneGeometry(1.5, 3.0);
    steam.translate(c[0], y + 2.22, c[1]);
    steams.push({ g: steam, part: 2 });
  });
  return { china: merge(all), steam: merge(steams) };
}
/** The two curtains, a sheet of cloth each; uv.x runs from the wall to the hem beside the glass. */
function curtains(): THREE.BufferGeometry {
  return merge([-1, 1].map(function (s) {
    const g: THREE.BufferGeometry = new THREE.PlaneGeometry(1, 1, 90, 24), at = g.getAttribute('position');
    for (let i = 0; i < at.count; i++) { const u = at.getX(i) + 0.5, v = at.getY(i) + 0.5; at.setXYZ(i, s * lerp(11.6, 6.7, u), lerp(-4.15, 5.6, v), 1.3); }
    return { g, part: s };
  }));
}

export class Room implements Part {
  uOpen = { value: 0 };
  uCup = { value: new THREE.Vector4() };
  room: THREE.Object3D[];
  constructor(kit: Kit, glass: GlassUniforms, view: THREE.Texture) {
    const word = { uWord: glass.uWord }, two = cups(), cup = Object.assign({ uCup: this.uCup }, word);
    this.room = [
      mesh(wood(), mat(kit, WOOD_VS, GLASS + WOOD_FS, Object.assign({ uOpen: this.uOpen }, glass)), 0),
      mesh(curtains(), mat(kit, CLOTH_VS, CLOTH_FS, Object.assign({ uView: { value: view }, uOpen: this.uOpen }, word), Object.assign({ depthWrite: false }, OVER)), 2),
      mesh(two.china, mat(kit, CUP_VS, CUP_FS, cup, OVER), 3),
      mesh(two.steam, mat(kit, CUP_VS, CUP_FS, cup, Object.assign({}, OVER, { depthWrite: false })), 4),
    ];
  }
  update(n: Now): void { this.uOpen.value = n.look.open; }
}
