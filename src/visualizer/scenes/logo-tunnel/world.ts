// Logo Tunnel: what every layer of the scene shares in its shaders (logo-tunnel.ts), and the things of the deep (deep.ts).

/** What every layer of the scene shares: the camera, the colours, the power, the noise. */
export const WORLD = /* glsl */ `
uniform vec3 uCamPos;
uniform mat3 uCamRot;
uniform float uTanHalf, uDist;
uniform vec3 uCRib, uCLine, uCLogo, uCSun, uCHaze, uCSea, uCRay;
uniform sampler2D uNoise;   // r and g: two fields of soft noise; it repeats
// Its own exit and entrance. uPow: how dark (x), the flare where the lights come on (y), how far the light behind
// the logo opens (z), the power left beyond the front (w); (0, 0, 0, 1) while it simply plays. uPowFront: the depth
// ahead of the camera where the dark ends, and how soft its edge is. uPowSun: the light's size (1 while it plays).
uniform vec4 uPow;
uniform vec2 uPowFront;
uniform float uPowSun;

// Smoothstep written out: falling ramps (edges reversed) are undefined for the built-in on some GPUs.
// Every call site has a non-zero edge span.
float ss(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
// atan(y, x) is undefined at the origin (an exact centre pixel, a ray down the axis): never ask it there.
float atan2s(float y, float x) { return atan(y, abs(x) + abs(y) < 1e-7 ? 1e-7 : x); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

// Its own exit and entrance: how much of its power anything at depth z has (the dark runs from the
// camera to uPowFront.x; the lights flare where they come on). Exactly 1 while the show simply plays.
float powerAt(float z) {
  float x = (z - uPowFront.x) / uPowFront.y;
  float y = x - 0.6;
  return 1.0 - uPow.x + uPow.x * ss(0.0, 1.0, x) * uPow.w + uPow.y * exp(-y * y * 4.0);
}

// The light the surface lets down: a web of bright lines that never stands still (q: level, world units).
float web(vec2 q, float lod) {
  float a = textureLod(uNoise, q * (9.0 / 256.0) + vec2(uTime * 0.011, 0.0), lod).r;
  float b = textureLod(uNoise, q * (9.0 / 256.0) + vec2(0.31, uTime * 0.013), lod).g;
  float w = 1.0 - min(abs(a - b) * 4.0, 1.0);
  return w * w;
}
`;

/** Tunnel space (x right, y up, z ahead of the camera) to clip space, as the full-screen layers see it. */
export const TO_CLIP = /* glsl */ `
vec4 toClip(vec3 w) {
  vec3 v = (w - uCamPos) * uCamRot;
  return vec4(v.x * uRes.y / (uTanHalf * uRes.x), v.y / uTanHalf, v.z * 1.001 - 0.1, v.z);
}
`;
