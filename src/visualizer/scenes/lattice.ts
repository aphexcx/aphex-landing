import { ShaderScene } from '../scene';
import { P } from './kit';

/**
 * Raymarched lattice: an endless 3D grid of solid logos. The camera glides
 * through the gap between two layers, rolling as it goes.
 */
export function lattice(): ShaderScene {
  return new ShaderScene('Lattice', 'peak', 1.0, /* glsl */ `
uniform sampler2D uSdf;
const vec3 CELL = vec3(3.0, 1.5, 4.5);
float sdLogo2(vec2 p) {
  vec2 b = vec2(1.0, 0.25);
  vec2 q = clamp(p, -b, b);
  float d = (texture2D(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5)).r - 0.5) * 0.25;
  return d + length(p - q);
}
float map(vec3 p, out vec3 id) {
  float layer = floor(p.z / CELL.z + 0.5);
  p.x += mod(layer, 2.0) * CELL.x * 0.5 + sin(layer * 1.7 + uTime * 0.2) * 0.4;
  id = floor(p / CELL + 0.5);
  vec3 q = p - CELL * id;
  float d = sdLogo2(q.xy);
  vec2 w = vec2(d, abs(q.z) - 0.07);
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0));
}
void main() {
  ${P}
  float tr = journey();
  float mode = mod(uVar + uSeed, 3.0);
  vec3 ro = vec3(sin(uTime * 0.13) * 1.6, CELL.y * 0.5 + sin(uTime * 0.21) * 0.12, -tr * CELL.z * 0.2);
  vec3 rd = normalize(vec3(p, -1.1));
  rd.xy *= rot(sin(uTime * 0.11) * 0.45);
  rd.xz *= rot(sin(uTime * 0.17) * 0.35 + (mode > 1.5 ? 0.6 : 0.0));
  rd.yz *= rot(sin(uTime * 0.09) * 0.2 + (mode > 0.5 && mode < 1.5 ? 0.35 : 0.0));
  float t = 0.0, glow = 0.0;
  vec3 id = vec3(0.0);
  bool hit = false;
  for (int i = 0; i < 80; i++) {
    float d = map(ro + rd * t, id);
    glow += exp(-max(d, 0.0) * 18.0) * 0.0012;
    if (d < 0.0015 + 0.001 * t) { hit = true; break; }
    t += d * 0.85;
    if (t > 44.0) break;
  }
  vec3 col = vec3(0.0);
  if (hit) {
    vec3 pos = ro + rd * t;
    vec3 tmp;
    vec2 e = vec2(0.004, -0.004);
    vec3 n = normalize(e.xyy * map(pos + e.xyy, tmp) + e.yyx * map(pos + e.yyx, tmp) + e.yxy * map(pos + e.yxy, tmp) + e.xxx * map(pos + e.xxx, tmp));
    float hsh = hash21(id.xy + id.z * 7.3);
    vec3 base = pal(hsh + id.z * 0.07);
    float diff = max(dot(n, -rd), 0.0);
    float fres = pow(1.0 - diff, 3.0);
    float blink = step(0.72, hash21(id.xy + id.z * 3.1 + floor(uBeats)));
    float wave = exp(-fract((id.z + uBeats * 0.5) / 6.0) * 8.0);
    col = base * (0.03 + 0.28 * diff) + uColA * fres * 0.2;
    col += base * (blink * 0.8 + wave * 0.9) * uBeat;
  }
  col *= exp(-t * 0.07);
  col += mix(uColB, uColC, 0.5 + 0.5 * sin(uTime * 0.3)) * glow * (0.25 + 0.5 * uBeat);
  col += uColA * uDrop * 0.5;
  gl_FragColor = vec4(col, 1.0);
}`);
}
