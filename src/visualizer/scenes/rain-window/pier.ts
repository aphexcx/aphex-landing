// The old pier: two scanned sections (planks, and the poles they lie on) three times one behind the other, every other time
// turned round, out into the lake. The path leads to it. (What the lake shows of it the lake draws itself: Land.standing.)

import * as THREE from 'three';
import { Kit, LAKE, mat, mesh } from './contract';
import { PIER, ALL_LAND } from './grass';

/** The two sections in the model's measure: they begin and end here, and the deck is this high. */
const FROM = -3.07, TO = -8.93, TOP = 2.63, LONG = FROM - TO;
/** How many times they stand one behind the other. */
const TIMES = 3;

const AT = /* glsl */ `
uniform float uNth;   // which time it is: 0 at the shore
/** A place of the model in the world: old wood, so the deck sags and leans a little as it goes. */
vec3 pierAt(vec3 p) {
  float back = mod(uNth, 2.0), out_ = mix(${FROM.toFixed(2)} - p.z, p.z - ${TO.toFixed(2)}, back) + uNth * ${LONG.toFixed(2)}, x = mix(p.x, -p.x, back);
  vec2 way = normalize(vec2(${PIER.slant.toFixed(3)}, -1.0));
  // (its posts stand higher over the deck than the scanned ones, boats were tied to them; and at the shore it comes down to the land)
  float y = p.y - ${TOP.toFixed(2)} + max(p.y - 2.69, 0.0) * 1.5 - 0.36 * sq(1.0 - smoothstep(-0.4, 3.0, out_)) + 0.035 * sin(out_ * 0.71 + 0.6) + x * 0.018 * sin(out_ * 0.93) - 0.0015 * out_;
  vec2 q = vec2(${PIER.x.toFixed(2)}, ${PIER.z.toFixed(2)}) + way * out_ + vec2(-way.y, way.x) * (x + 0.05 * sin(out_ * 0.52));
  return vec3(q.x, ${PIER.deck.toFixed(3)} + y, q.y);
}
vec3 pierTurn(vec3 n) {
  vec2 way = normalize(vec2(${PIER.slant.toFixed(3)}, -1.0)), h = n.xz * mix(1.0, -1.0, mod(uNth, 2.0));
  return vec3(-way.y * h.x - way.x * h.y, n.y, way.x * h.x - way.y * h.y);
}
`;
const PIER_VS = AT + /* glsl */ `
varying vec3 vP, vN; varying vec2 vT;
void main() { vP = pierAt(position); vN = pierTurn(normal); vT = uv; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`;
const PIER_FS = ALL_LAND + /* glsl */ `
uniform sampler2D uWood, uWoodN;
varying vec3 vP, vN; varying vec2 vT;
void main() {
  vec3 v = eyeWay(vP), base = texture2D(uWood, vT).rgb;
  vec2 b = texture2D(uWoodN, vT).rg * 2.0 - 1.0;
  float up = smoothstep(0.5, 0.95, vN.y), low = 1.0 - smoothstep(0.02, 0.30, vP.y - LAKE - 0.05 * vnoise(vP.xz * 9.0));
  // years in the sun have made the deck pale; near the water it is black and green
  base = mix(base, vec3(lum(base)) * vec3(1.18, 1.08, 0.94), 0.45) * mix(1.15, 1.75, up * (1.0 - 0.6 * uGust.w));
  base = mix(base, base * vec3(0.32, 0.38, 0.26), low);
  vec3 n = bumped(unit(vN), vP, vT, vec2(b.x, -b.y) * 1.2);
  // rain stands on the boards in sheets
  float film = uGust.w * up * (0.35 + 0.65 * smoothstep(0.30, 0.65, vnoise(vP.xz * vec2(1.7, 2.3))));
  n = unit(mix(n, vec3(0.0, 1.0, 0.0), 0.75 * film));
  float ao = mix(0.42, 1.0, smoothstep(-0.65, 0.0, vP.y - ${PIER.deck.toFixed(3)}));
  float sun = shadeAt(vP);
  vec3 col = lit(base * mix(1.0, 0.7, film), n, v, mix(0.80, 0.12, film), ao, 0.0, sun);
  col = mix(col, stillAt(v, n, sun), film * (0.02 + 0.75 * pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 5.0)));
  gl_FragColor = vec4(risen(hazed(col, vP)), 1.0);
}`;
/** Leaves the two level sections of the model and drops what hangs on them: a third one that has sunk, and a ladder (all that is lower than `floor`). */
function only(g: THREE.BufferGeometry, floor: number): void {
  const p = g.getAttribute('position'), ix = g.index!, keep: number[] = [];
  for (let i = 0; i < ix.count; i += 3) {
    let low = 9, far = 9, near = -99, side = 9;
    for (let k = 0; k < 3; k++) { const v = ix.getX(i + k), z = p.getZ(v); low = Math.min(low, p.getY(v)); far = Math.min(far, z); near = Math.max(near, z); side = Math.min(side, Math.abs(p.getX(v))); }
    if (low >= floor && far > TO && (near > -8.80 || (side > 0.685 && low > 2.40 && floor < 0) || floor > 0)) keep.push(ix.getX(i), ix.getX(i + 1), ix.getX(i + 2));
  }
  g.setIndex(keep);
}
/** What to draw outside, and what throws shade. */
export function pier(kit: Kit): { outside: THREE.Object3D[]; shades: THREE.Object3D[] } {
  const outside: THREE.Object3D[] = [], shades: THREE.Object3D[] = [], S = kit.stock;
  const planks = new THREE.BufferGeometry(), poles = new THREE.BufferGeometry();
  S.model('things.bin.gz', function (p) { only(p.into(planks, 'pier.planks'), 2.2); only(p.into(poles, 'pier.poles'), -9); });
  for (let nth = 0; nth < TIMES; nth++) {
    const uNth = { value: nth };
    const shade = mat(kit, PIER_VS, 'void main() { gl_FragColor = vec4(1.0); }', { uNth }, { side: THREE.DoubleSide });
    for (const [g, name] of [[planks, 'pier-planks'], [poles, 'pier-poles']] as Array<[THREE.BufferGeometry, string]>) {
      outside.push(mesh(g, mat(kit, PIER_VS, PIER_FS, { uNth, uWood: { value: S.picture(name + '.webp', { colour: true }) }, uWoodN: { value: S.picture(name + '-n.webp') } }), 4));
      shades.push(mesh(g, shade));
    }
  }
  return { outside, shades };
}
