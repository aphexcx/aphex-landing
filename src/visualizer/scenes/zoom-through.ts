import { ShaderScene } from '../scene';
import { P } from './kit';

/** Infinite zoom: logos nested inside logos, flying through each one. */
export function infiniteZoom(): ShaderScene {
  return new ShaderScene('Zoom Through', 'peak', 1.0, /* glsl */ `
void main() {
  ${P}
  float z = journey() * 0.5;
  float S = 2.6;
  vec3 col = vec3(0.0);
  float base = floor(z);
  for (int i = -1; i < 6; i++) {
    float id = base + float(i);
    float L = id - z;                    // < 0: already passed (huge)
    float size = pow(S, -L);
    vec2 q = p / size * 1.15;
    q *= rot(sin(id * 1.7 + uSeed) * 0.45 + sin(uTime * 0.2) * 0.1);
    vec2 g = logo(q);
    float fade = smoothstep(-0.9, 0.0, L) * smoothstep(5.5, 3.0, L) * (0.3 + 0.7 * smoothstep(-0.3, 0.8, L));
    vec3 c = pal(id * 0.19);
    float hit = exp(-abs(L - 0.8) * 2.0) * uBeat * 1.0;
    col += c * (g.x * (0.8 + hit) + g.y * 0.45) * fade;
  }
  // Streaks rushing outward
  float r = length(p);
  float a = atan(p.y, p.x);
  float lane = floor(a * 40.0 / TAU);
  float h = hash11(lane + uSeed);
  float streak = step(0.86, h) * smoothstep(0.0, 0.08, fract(h * 13.0 - r * 1.5 + uTravel * 0.5 * (0.5 + h)) - 0.92);
  col += uColB * streak * (0.15 + 0.5 * uInt) * smoothstep(0.1, 0.6, r);
  col += uColA * uDrop * 0.5;
  gl_FragColor = vec4(col, 1.0);
}`);
}
