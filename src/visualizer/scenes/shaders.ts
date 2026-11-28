// Fullscreen shader scenes. All of them are built from the Aphex logo.

import { ShaderScene } from '../scene';

const P = 'vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;\n';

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
