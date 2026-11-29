import { ShaderScene } from '../scene';
import { P } from './kit';

/** A neon plane of logos racing toward a giant logo on the horizon. */
export function horizon(): ShaderScene {
  return new ShaderScene('Horizon', 'peak', 1.0, /* glsl */ `
void main() {
  ${P}
  vec3 col = vec3(0.0);
  float hy = -0.02;
  float y = p.y - hy;
  // Sky + horizon logo, like a rising sun
  float sky = smoothstep(0.55, 0.0, y) * step(0.0, y);
  col += uColC * sky * 0.25;
  vec2 hl = logo((p - vec2(0.0, 0.16)) * 1.35);
  col += mix(uColA, uColB, smoothstep(0.0, 0.3, y)) * hl.x * (0.7 + uBeat * 0.4) + uColB * hl.y * (0.25 + uBeat * 0.4);
  // Floor (and mirrored ceiling on some phrases)
  float ceil = mod(uVar, 2.0);
  if (y < 0.0 || ceil > 0.5) {
    float ay = abs(y) + 1e-4;
    float d = 0.22 / ay;
    float travel = journey();
    vec2 w = vec2(p.x * d, d + travel * 0.75);
    vec2 cs = vec2(2.7, 1.5);
    vec2 id = floor(w / cs);
    vec2 lp = mod(w, cs) - 0.5 * cs;
    vec2 L = logo(lp * vec2(1.0, 1.6));
    vec2 gl = abs(mod(w, cs) - 0.5 * cs) / cs;
    float grid = smoothstep(0.49, 0.5, max(gl.x, gl.y));
    float wave = fract((id.y - travel * 0.5) / 6.0);
    float flash = exp(-wave * 10.0) * uInt;
    float fog = exp(-d * 0.09) * (y < 0.0 ? 1.0 : 0.45);
    vec3 c = pal(id.y * 0.07 + id.x * 0.11);
    col += (c * (L.x * (0.5 + flash * 2.0) + L.y * 0.2) + uColB * grid * (0.35 + uBeat * 0.8)) * fog;
  }
  col += uColB * exp(-abs(y) * 60.0) * (0.5 + uBeat);
  col += uColA * uDrop * 0.5;
  gl_FragColor = vec4(col, 1.0);
}`);
}
