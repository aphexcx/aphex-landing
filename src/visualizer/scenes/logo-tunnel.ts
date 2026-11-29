import { ShaderScene } from '../scene';
import { P } from './kit';

/** Flying down a tunnel whose walls are rings of logos; one ring per beat. */
export function tunnel(): ShaderScene {
  return new ShaderScene('Logo Tunnel', 'peak', 1.1, /* glsl */ `
void main() {
  ${P}
  p += 0.07 * vec2(sin(uTime * 0.37), cos(uTime * 0.29));
  p *= rot(0.3 * sin(uTime * 0.21));
  float r = length(p) + 1e-4;
  float a = atan(p.y, p.x);
  // Travel: a push on each beat (fast-out ease), smooth when quiet
  float travel = journey();
  float z = 0.32 / r + travel * 0.5;
  float ring = floor(z);
  float N = 5.0 + mod(uSeed, 3.0);
  float dir = mod(ring, 2.0) * 2.0 - 1.0;
  float u = a / TAU * N + dir * uTime * 0.12 + ring * 0.5;
  float v = fract(z);
  vec2 lp = vec2((0.5 - fract(u)) * 2.5, (v - 0.5) * 0.85);
  vec2 L = logo(lp);
  float depth = smoothstep(0.02, 0.35, r);           // dark far end
  float lead = ring - floor(travel * 0.5);            // ring index relative to the camera
  float flash = exp(-abs(lead - 1.0) * 1.5) * uBeat * 1.2;
  vec3 c = pal(ring * 0.13 + uTime * 0.02);
  vec3 col = c * (L.x * (0.9 + flash) + L.y * 0.35);
  // Ring seams
  float seam = smoothstep(0.035, 0.0, abs(v - 0.02)) * 0.6;
  col += uColB * seam * (0.4 + uBeat);
  // Glow at the far end, with the logo hanging in it
  vec2 core = logo(p * (3.4 - uKick * 0.4));
  col += uColA * (core.x * 1.0 + core.y * 0.35) * (0.6 + uBeat * 0.5);
  col *= depth;
  col += uColC * 0.25 * smoothstep(0.25, 0.0, r);
  col += uColA * uDrop * 0.6;
  gl_FragColor = vec4(col, 1.0);
}`);
}
