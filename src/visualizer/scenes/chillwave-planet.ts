// Chillwave Planet: ported from 'chillwave planet' by z0rg, shadertoy.com/view/ftV3zK
// (Common + Buffer A, which reads itself from the last frame, + Image, through the Shadertoy kit).
// A break scene: a reflective grid under a huge planet, a winding river toward the horizon.
//
// The three tabs below are z0rg's code. What the port adds (each marked "Aphex" in the GLSL):
// - THE LOGO: an extruded Aphex logo floats on the horizon in front of the planet, a monument with a
//   neon tube just inside every edge (palette colour travelling along the letters), a softly glowing
//   face, the planet's halo around it, and its reflection in the river and the glossy grid.
// - THE BEAT, in place of z0rg's microphone: his equaliser in the sky reads a spectrum rebuilt from the
//   bass, the kick and the mids; a wave of light runs away down the grid on every kick; the logo's
//   neon lifts on the kick and flares on the drop; a sheen sweeps the logo and the sun's rays turn a
//   notch on every bar; each 16-beat phrase moves the camera (four views, glided), changes how strongly
//   the palette tints the world and how brightly the logo's face glows, and sends a shooting star over.
//   The stars twinkle with the highs and the river ripples with the bass. iTime is the page's travel
//   clock, so the river and the planet slow right down in a breakdown.
// - EYE CANDY: fireflies drifting toward the camera (and reflected in the river), a planet surface that
//   turns, twinkling stars.
// - COLOUR: the three live palette colours tint z0rg's colours (keeping their brightness): strongly
//   on odd phrases, lightly on even ones, so his own dusk comes round again in every palette.
// - FIXES the page needs: z0rg's planet used a photo texture the kit does not have, so its surface is
//   made from the grey-noise texture; the glossy reflections' random seed follows the frame count (the
//   travel clock can stand nearly still); the one-second fade-in is gone (the director crossfades);
//   rays that bounce off the ground look up the sky directly (z0rg's map has nothing above the ground,
//   so his 256-step trace always missed); his vignette is eased because the page adds its own.
// - ITS OWN EXIT AND ENTRANCE (transitions-interface.md): NIGHT FALLS and THE PLANET RISES. It comes in at a
//   breakdown out of the night: the horizon glows first, the planet rises lit above it with its rays, the dusk
//   spreads over the sky, the grid lights up from the horizon toward the camera, and the equaliser grows last.
//   When the kick is back (or the phrase moves on) night falls the same way backwards, quickly, down to the
//   logo's neon, the stars and the fireflies over a dark plain: light on black, which the next show adds over.

import * as THREE from 'three';
import { Frame, Scene } from '../scene';
import { ShadertoyScene } from './shadertoy-kit';

// Phases that onFrame keeps and wraps, and the effects that restart on the beat clock. Each wrap must be a whole
// number of periods of everything that reads it, and each restart must begin and end invisible, or the picture
// jumps (test/chillwave-planet.test.ts checks every one). The GLSL below reads these same numbers.
export const SPIN_WRAP = 1000;       // radians of planet spin before it wraps (the noise moves 10 and 13 repeats)
export const PLANET_LON = 0.01;      // noise texture units per radian of planet longitude
export const PLANET_LAT = 0.02;      // noise texture units per radian of planet latitude
export const WARP_SCALE = 1.3;       // the warp noise reads the planet's coordinates this much finer
export const FBM_LAC = 2;            // each fbm octave reads the texture this much finer (whole: octaves repeat too)
export const TURN_WRAP = Math.PI * 2; // radians of ray turn before it wraps
export const RAY_FREQS = [12, 7, 5]; // z0rg's three ray fans: sin(an * f)
export const SCAN_WRAP = 1;          // the logo's scan lines: fract(h * 40 + scroll)
export const SHEEN_FROM = -2.2;      // the logo's sheen sweeps from here to SHEEN_TO in the first half of a bar,
export const SHEEN_TO = 2.2;         // entering and leaving outside the logo
export const SHEEN_SLOPE = 2.5;      // the sheen is the line x + SHEEN_SLOPE * y = sweep, in logo units
export const SHEEN_SHARP = 9;
export const STAR_FADE_IN = 0.08;    // share of a shooting star's flight over which it fades in
export const ENV_CUT = 2;            // the sky's azimuth (atan / PI) jumps by this behind the camera (seen in the logo's mirror)
export const STAR_SCALE = 4;         // the stars read the noise at the sky's coordinates times this
export const TWINKLE_SCALE = 1.5;    // the stars' twinkle reads the noise at the sky's coordinates times this
export const MOTE_EDGE = 0.15;       // fireflies fade to nothing over this share of a cell before its border
export const MOTE_FADE_H = 0.25;      // fireflies fade over this height (world units) at the top and bottom of their layer
export const HALO_EDGE = 0.05;       // the logo's halo fades over this many logo units before the logo texture's box ends
// Its own exit and entrance (night falls, the planet rises): test/chillwave-planet.test.ts checks every number.
export const NIGHT_SINK = 0.72;      // how far the planet (and its rays and equaliser) sinks at night, in sky units: the
                                     // horizon is ~0.31 under its centre and its radius is 0.3, so it and its glow are gone
export const GRID_FAR = 10;          // the grid's lines show within this distance of the camera (they fade out by it)
export const GRID_EDGE = 5;          // the soft edge of the light front that lights the grid, in world units
const g = function (x: number): string { return x.toFixed(6); };

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function ramp(a: number, b: number, x: number): number { return Math.min(1, Math.max(0, (x - a) / (b - a))); }

/**
 * How far night has fallen: its own exit (night falls), or its own entrance played backwards (the planet rises).
 * 0 while no own move of its plays (also on a frame without the change fields, or a broken one): the usual picture.
 * A pure function of the frame, so a change that runs back runs the picture back with it.
 */
export function nightOf(f: Frame): number {
  const n = !f.own ? 0 : f.exit > 0 ? f.exit : 1 - f.arrive;
  return n > 0 ? Math.min(1, n) : 0;
}

/**
 * The night's uniforms at a dawn `r` (0 night, 1 the usual dusk), in the order the entrance plays them: the
 * horizon's light (and the planet's own) first, the planet rising, the dusk over the sky, the grid's light front
 * running from the horizon to the camera, the equaliser last. At r = 1 every value is exactly its rest value
 * (the GLSL then multiplies by exactly 1 and adds exactly 0: the usual picture, to the bit).
 */
export function nightUniforms(r: number, out: THREE.Vector4): number {
  // the planet: squared, so it passes the hidden part of its way (under the horizon, behind the logo) quickly
  // and spends the move's middle rising in sight, settling gently onto its seat
  const up = 1 - smooth(0, 0.85, r);
  out.set(
    NIGHT_SINK * up * up,                                                     // x: the planet's sink
    1 - smooth(0.2, 0.85, r),                                                 // y: the sky's dark
    GRID_FAR + GRID_EDGE - (GRID_FAR + 2 * GRID_EDGE) * ramp(0.45, 0.95, r), // z: the grid's light front
    1 - smooth(0.55, 1, r));                                                  // w: the equaliser's dark
  return 1 - smooth(0, 0.3, r);                                               // the horizon's dark
}

const COMMON = String.raw`
// This work is licensed under the Creative Commons Attribution-NonCommercial-ShareAlike 3.0
// Unported License. To view a copy of this license, visit http://creativecommons.org/licenses/by-nc-sa/3.0/
// or send a letter to Creative Commons, PO Box 1866, Mountain View, CA 94042, USA.
// =========================================================================================================

#define sat(a) clamp(a, 0., 1.)
#define PI 3.141592653

mat2 r2d(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

vec2 _min(vec2 a, vec2 b)
{
    if (a.x < b.x)
        return a;
    return b;
}

// Stolen from 0b5vr here https://www.shadertoy.com/view/ss3SD8
float hash11(float p)
{
    return (fract(sin((p)*114.514)*1919.810));
}

// ---- Aphex additions (set each frame by onFrame below) ----
uniform vec4 uCam;   // x: camera orbit angle (z0rg's t = 4.68), y: camera height, z: lens (z0rg's 5.), w: roll
uniform vec4 uMood;  // x: beats since the last kick, y: logo light, z: palette strength, w: beats since the phrase
uniform vec4 uMove;  // x: planet spin, y: ray turn, z: scan-line scroll, w: shooting-star seed
uniform float uFill; // how strongly the logo's face glows (changes by phrase)
uniform float uAimY; // height of the point the camera looks at, on the monument (sets the camera's pitch)
// its own exit and entrance (night falls, the planet rises): x the planet's sink, y the sky's dark, z the grid's
// light front (lit beyond it), w the equaliser's dark; (0, 0, -GRID_EDGE, 0) while it simply plays
uniform vec4 uNight;
uniform float uNightHz; // the horizon's dark (its haze and its line) and the planet's own light's; 0 while it plays
`;

const BUF_A = String.raw`
// This work is licensed under the Creative Commons Attribution-NonCommercial-ShareAlike 3.0
// Unported License. To view a copy of this license, visit http://creativecommons.org/licenses/by-nc-sa/3.0/
// or send a letter to Creative Commons, PO Box 1866, Mountain View, CA 94042, USA.
// =========================================================================================================

// Aphex: z0rg's equaliser read the microphone's spectrum. Here it reads the page's beat: a spectrum rebuilt from
// the bass, the kick and the mids (bass in the middle bars, falling toward the sides), with a slow ripple per bar.
float fftBeat(float x)
{
    float lvl = .6 + .3 * sat(aphexBass) + .25 * aphexKick * aphexInt;
    float s = lvl * (.55 + .45 * exp(-x * 12.)) + .12 * sat(aphexMid);
    s += .045 * sin(x * 170. + iTime * 1.3) + .03 * sin(x * 61. - iTime * 2.1);
    return s;
}
#define FFT(a) max(fftBeat(a)-.25, 0.)

// Aphex: atan(0, 0) is undefined in GLSL (a NaN on some GPUs): the planet's centre pixel, a ray straight up
float atan2s(float y, float x) { return atan(y, abs(x) + abs(y) < 1e-9 ? 1. : x); }

float seed;
float rand()
{
    seed++;
    return hash11(seed);
}

// ===== Aphex: palette routing. Keeps the original colour's brightness, moves its hue to the palette. =====
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 tone(vec3 orig, vec3 pal)
{
    vec3 p = pal * (luma(orig) / max(luma(pal), 0.02));
    return mix(orig, p, uMood.z);
}
// the big sky gradients take the palette only half as strongly, so z0rg's dusk is always under it
vec3 toneBg(vec3 orig, vec3 pal)
{
    vec3 p = pal * (luma(orig) / max(luma(pal), 0.02));
    return mix(orig, p, uMood.z * .5);
}
// the accents (equaliser, horizon line, stars) always carry the palette, so every palette shows in every phrase
vec3 toneAcc(vec3 orig, vec3 pal)
{
    vec3 p = pal * (luma(orig) / max(luma(pal), 0.02));
    return mix(orig, p, .8);
}

// ===== Aphex: the logo monument. The ground is y = 0 and -y is UP in this world (z0rg's camera hangs below
// the plane and getCam flips the picture). Logo x runs along +z (screen right), logo y along -y.
const float MON_X = 36.;   // distance of the monument's centre down the river
const float MON_S = 38.;   // world units per logo unit: the logo is 76 wide and 15 tall
const float MON_T = 1.6;   // half thickness
const float MON_L = 2.4;   // it floats this high, so the white-hot horizon runs under it, not behind its lowest bars
vec2 monLogo(vec3 p) { return vec2(p.z, -p.y - MON_L) / MON_S - vec2(0., .2); }
float sdMon(vec3 p)
{
    vec3 q = p - vec3(MON_X, 0., 0.);
    float d2 = aphexLogoDist(monLogo(p)) * MON_S;
    vec2 w = vec2(d2, abs(q.x) - MON_T);
    return min(max(w.x, w.y), 0.) + length(max(w, 0.));
}
// Ray against the monument's bounding box (slab test), then a short march inside it. Returns the hit distance or -1.
float traceMon(vec3 ro, vec3 rd, float tmax)
{
    vec3 bmin = vec3(MON_X - MON_T - .1, -.42 * MON_S - MON_L, -1.02 * MON_S);
    vec3 bmax = vec3(MON_X + MON_T + .1, -MON_L + .5, 1.02 * MON_S);
    vec3 inv = 1. / mix(rd, vec3(1e-6), vec3(lessThan(abs(rd), vec3(1e-6))));
    vec3 t0 = (bmin - ro) * inv, t1 = (bmax - ro) * inv;
    vec3 tn = min(t0, t1), tf = max(t0, t1);
    float a = max(max(tn.x, tn.y), tn.z), b = min(min(tf.x, tf.y), tf.z);
    if (b < max(a, 0.) || a > tmax) return -1.;
    float t = max(a, 0.);
    b = min(b, tmax);
    for (int i = 0; i < 48; ++i)
    {
        float d = sdMon(ro + rd * t);
        if (d < .002 * t) return t;
        t += d;
        if (t > b) break;
    }
    return -1.;
}
vec3 monNorm(vec3 p)
{
    vec2 e = vec2(.03, 0.);
    vec3 g = vec3(sdMon(p + e.xyy) - sdMon(p - e.xyy), sdMon(p + e.yxy) - sdMon(p - e.yxy), sdMon(p + e.yyx) - sdMon(p - e.yyx));
    return g / max(length(g), 1e-6);
}

vec3 getEnv(vec3 rd);
// The monument's look: a dark mirror body that reflects z0rg's sky, a face that glows in the palette toward its top,
// a neon tube just inside every edge, and a sheen that sweeps across it on each bar.
vec3 shadeMon(vec3 p, vec3 rd, vec3 n)
{
    vec2 lp = monLogo(p);
    float d2 = aphexLogoDist(lp);
    float h = sat((lp.y + .2) / .4);                 // 0 at the foot, 1 at the top
    float fres = pow(1. - sat(dot(-rd, n)), 3.);
    vec3 env = getEnv(reflect(rd, n));
    vec3 col = env * (.04 + .3 * fres);
    float light = uMood.y;
    if (n.x < -.5)
    {
        // front face
        vec3 grad = mix(aphexColC, aphexColB, sat(h * 1.6));
        grad = mix(grad, aphexColA, sat(h * 1.8 - .9));
        // fine scan lines that slide down each bar, and the faint seams of the panels the monument is built from
        float stripe = .82 + .18 * smoothstep(.2, .5, abs(fract(h * 40. + uMove.z / ${g(SCAN_WRAP)}) - .5));
        float panel = .8 + .2 * smoothstep(.0, .03, abs(fract(lp.x * 10.) - .5));
        // the upper half glows (it stands against the planet's dark side), the lower half stays a dark silhouette
        // (it stands against the white-hot horizon): the letters read against both
        // (at night the face dims; the neon tube below stays, so the letters read on the dark plain)
        col += grad * stripe * panel * (.1 + .7 * uFill) * (.6 + .6 * light) * (.12 + .88 * smoothstep(.25, .95, h)) * (1. - .6 * uNight.y);
        // the neon tube: palette colour that travels slowly along the letters, flaring on the kick and the drop
        float e = abs(d2 + .014);
        vec3 neon = mix(aphexPal(lp.x * .22 - iTime * .03), vec3(1.), .45);
        col += neon * (exp(-e * 200.) + .5 * exp(-e * 40.)) * (1. + 1.6 * light + 2. * aphexDrop);
        // a sheen sweeps across the face in the first half of every bar
        float sw = mix(${g(SHEEN_FROM)}, ${g(SHEEN_TO)}, smoothstep(0., .5, aphexBar));
        float sheen = exp(-abs(lp.x + lp.y * ${g(SHEEN_SLOPE)} - sw) * ${g(SHEEN_SHARP)}) * (1. - smoothstep(.35, .5, aphexBar));
        col += mix(aphexColA, vec3(1.), .5) * sheen * (.15 + .45 * aphexInt) * (stripe * .7 + .3);
    }
    else
    {
        // sides and tops: catch the planet's rim light from behind (none at night)
        col += aphexColA * .25 * sat(-n.y) * (.4 + light) * (1. - uNight.y);
    }
    return col;
}
// The halo the planet's light makes around the letters (the logo texture's soft glow, on the face's plane).
vec3 monHalo(vec3 ro, vec3 rd)
{
    if (rd.x <= 0.) return vec3(0.);
    float t = (MON_X - MON_T - ro.x) / rd.x;
    if (t < 0.) return vec3(0.);
    vec3 p = ro + rd * t;
    vec2 lp = monLogo(p);
    // the glow fades out before the logo texture's box ends (outside it the lookup is 0: a hard edge otherwise)
    float win = sat((1. - abs(lp.x)) / ${g(HALO_EDGE)}) * sat((.25 - abs(lp.y)) / ${g(HALO_EDGE)});
    vec2 g = aphexLogo(lp);
    return mix(aphexColB, aphexColA, .4) * g.y * win * (.2 + .3 * uMood.y) * (1. - uNight.y);
}

vec2 map(vec3 p)
{
    vec2 acc = vec2(10000.,-1.);
    //acc = _min(acc, vec2(length(p)-2., 0.));
    acc = _min(acc, vec2(-p.y, 0.));
    return acc;
}

// ===== Aphex: the planet's surface (z0rg's photo texture is not in the kit): a banded sphere that turns =====
float fbm(vec2 p)
{
    float v = 0., a = .5;
    for (int i = 0; i < 4; ++i)
    {
        v += a * texture(iChannel2, p).x;
        p = p * ${g(FBM_LAC)} + vec2(.17, .31);
        a *= .5;
    }
    return v;
}
float planetSurf(vec2 q)
{
    // q: point on the planet's disc, radius 1; the surface turns slowly about the planet's axis
    float z = sqrt(max(0., 1. - dot(q, q)));
    float lon = atan2s(q.x, z) + uMove.x;
    float lat = asin(clamp(q.y, -1., 1.));
    vec2 sp = vec2(lon * ${g(PLANET_LON)}, lat * ${g(PLANET_LAT)});
    float warp = fbm(sp * ${g(WARP_SCALE)} + vec2(.3, .7));
    float v = fbm(sp + vec2(warp * .03, warp * .05));
    float veins = 1. - abs(v * 2. - 1.);                // ridges: the dark cracks of an organic surface
    return sat(.2 + .95 * pow(max(veins, 0.), 1.6));
}

vec3 getEnv(vec3 rd)
{
    rd.xy *= r2d(.5);
    vec2 uv = vec2(atan2s(rd.z, rd.x)/PI, (acos(clamp(rd.y, -1., 1.))/PI-.5)*2.);
    // Aphex: its own exit and entrance (night falls, the planet rises). L: the dusk's light over the sky; dim: the
    // night's dimming of the sky's base; E: the equaliser; PL: the planet's own light (it rises lit). All exactly 1
    // while the show simply plays.
    float L = 1. - uNight.y;
    float dim = 1. - .45 * uNight.y;
    float E = 1. - uNight.w;
    float PL = 1. - uNightHz;
    float gradf = 3.;
    vec3 up = mix(vec3(0.161,0.055,0.239),toneBg(vec3(0.639,0.059,0.341), aphexColC),sat(uv.y*gradf) * L);
    vec3 low = mix(vec3(0.161,0.055,0.239),toneBg(vec3(0.157,0.345,0.337), aphexColB),sat(-uv.y*gradf) * L);
    vec3 back = mix(low, up, float(uv.y > 0. ? low : up)) * dim;

    float stars = pow(texture(iChannel2, uv*${g(STAR_SCALE)}).x, 10.);
    // Aphex: the stars twinkle, more with the highs (and shine brighter at night)
    stars *= (.55 + .45 * sin(texture(iChannel2, uv * ${g(TWINKLE_SCALE)}).x * 40. + iTime * 3.) + .6 * aphexHigh) * (1. + 1.5 * uNight.y);

    uv.x *= 1.75;
    // Aphex: the planet, its rays and the equaliser sink below the horizon as night falls (pv: about the planet)
    vec2 pv = uv + vec2(0., uNight.x);
    float an = atan2s(pv.y, pv.x) + uMove.y;
    back += ((.35*tone(vec3(0.945,0.220,0.310), aphexColB)*sat(sin(an*${g(RAY_FREQS[0])})+.8))*(1.-sat(length(pv*2.)))+
    .5*tone(vec3(0.945,0.263,0.216), aphexColB)*sat(sin(an*${g(RAY_FREQS[1])}+1.)+.7)*(1.-sat(length(pv*1.5)))+
    .5*tone(vec3(1.000,0.533,0.502), aphexColA)*sat(sin(an*${g(RAY_FREQS[2])})+.5)*(1.-sat(length(pv*1.)))) * L;

        float rep = 0.05;
    vec2 uv2 = pv-vec2(0.,0.05);
    uv2 *= 1.5;
    float id = floor((uv2.x+rep*.5)/rep);
    uv2.x = mod(uv2.x+rep*.5,rep)-rep*.5;
    float height = pow(FFT(abs(id*.01)),1.)*.8 * E;
    float shape = max(abs(uv2.y)-height, abs(uv2.x)-0.001);
    vec3 rgbs = mix(vec3(0.208,0.675,0.431)*0., toneAcc(vec3(0.180+sin(id+iTime)*.5+.5,0.820,0.659+sin(-id+iTime)*.5+.5), aphexPal(id * .07 + iTime * .05)), sat((abs(uv2.y))*10.));
    back += rgbs*(1.-sat(shape*400.))*(1.-sat(abs(uv.x*2.)-.5)) * E;

    float psz = .3;
    float planet = length(pv)-psz;
    vec3 col = back+stars*toneAcc(vec3(0.580,0.804,0.820), aphexColA)*.5;
    vec3 planetrgb = vec3(0.161,0.055,0.239)*.75*dim
    +tone(vec3(0.961,0.000,0.192), aphexColC)*pow(planet < .005 ? planetSurf(pv / psz) : 0.,3.)*sat(pv.y*5.)*PL;
    planetrgb += tone(vec3(1.000,0.173,0.078), aphexColB)*(1.-sat((abs(planet)-.001)*50.))*sat(pv.y*5.)*PL;
    col = mix(col, planetrgb, 1.-sat(planet*400.));

    col += .5*tone(vec3(1.000,0.173,0.078), aphexColB)*(1.-sat((abs(planet)-.01)*20.))*sat(pv.y*5.)*PL;
    col += tone(vec3(1.000,0.314,0.141), aphexColB)*(1.-sat(planet*100.))*.15*PL;

    col += .25*rgbs*(1.-sat(shape*10.))*(1.-sat(abs(uv.x*2.)-.5))*sat(planet*10.) * E;

    // Aphex: a shooting star across the upper sky at the start of each phrase
    float sp = uMood.w / 6.;
    if (sp < 1.)
    {
        float sh = uMove.w;
        vec2 a = vec2(-.9 + hash11(sh) * .6, .55 + hash11(sh + 1.) * .25);
        vec2 dir = normalize(vec2(1., -.35 - hash11(sh + 2.) * .2));
        vec2 head = a + dir * sp * 1.8;
        vec2 rel = uv - head;
        float along = dot(rel, -dir), across = abs(dot(rel, vec2(-dir.y, dir.x)));
        float trail = sat(1. - along / .35) * step(0., along) * exp(-across * 900.) + exp(-length(rel) * 300.);
        col += aphexColA * trail * (1. - sp) * smoothstep(0., ${g(STAR_FADE_IN)}, sp) * 1.5 * sat(planet * 20.);
    }
    return col;
}
float _cube(vec3 p, vec3 s)
{
    vec3 l = abs(p)-s;
    return max(l.x, max(l.y, l.z));
}
vec3 getCam(vec3 rd, vec2 uv)
{
    vec3 r = normalize(cross(rd, vec3(0.,1.,0.)));
    vec3 u = normalize(cross(rd, r));
    uv *= r2d(uCam.w);
    return normalize(rd+(r*uv.x+u*uv.y)*uCam.z);
}

vec3 getNorm(vec3 p, float d)
{
    vec2 e = vec2(0.001,0.);
    return normalize(vec3(d)-vec3(
    map(p-e.xyy).x,
    map(p-e.yxy).x,
    map(p-e.yyx).x));
}

vec3 trace(vec3 ro, vec3 rd, int steps)
{
    vec3 p = ro;
    for (int i = 0; i < steps; ++i)
    {
        vec2 res = map(p);
        if (res.x < 0.001)
            return vec3(res.x, distance(p, ro), res.y);
        p+=rd*res.x;
    }
    return vec3(-1.);
}

vec3 getMat(vec3 res, vec3 rd, vec3 p, vec3 n)
{
    return vec3(.1);
}

// Aphex: fireflies hovering over the ground and drifting toward the camera: three layers, each a plane facing
// the camera that comes closer as the journey goes on; each cell of a plane holds at most one mote.
float gCamX;
vec3 motes(vec3 ro, vec3 rd, float tmax)
{
    vec3 acc = vec3(0.);
    if (abs(rd.x) < .05) return acc;
    for (int k = 0; k < 3; ++k)
    {
        float fk = float(k);
        float D = mod(3. + fk * 5. - iTime * 1.1, 15.) + 1.2;
        float t = (gCamX + D - ro.x) / rd.x;
        if (t < 0. || t > tmax) continue;
        vec3 p = ro + rd * t;
        vec2 off = vec2(fk * 3.7 + floor((3. + fk * 5. - iTime * 1.1) / 15.) * 5.3, 0.);
        vec2 cell = vec2(p.z, p.y) / .9 + off;
        vec2 id = floor(cell);
        vec2 f = fract(cell);
        float h = hash11(id.x * 17.31 + id.y * 131.7 + fk * 7.1);
        if (h < .55) continue;
        // kept away from its cell's border (its glow fades out before the border: a cell never cuts a glow)
        vec2 c = vec2(hash11(h * 91.3), hash11(h * 57.9)) * .4 + .3;
        c += .08 * vec2(sin(iTime * (.6 + h) + h * 30.), cos(iTime * (.5 + h) + h * 20.));
        float y = (id.y + c.y) * .9;           // world y of the mote (above the ground: y < 0)
        float hf = sat((-.15 - y) / ${g(MOTE_FADE_H)}) * sat((y + 2.4) / ${g(MOTE_FADE_H)});
        if (hf <= 0.) continue;
        float r = .05 + .05 * hash11(h * 13.7);
        float px = t * .0045;                  // about a pixel at this distance
        float re = max(r, px);
        float dd = length(f - c) * .9;
        float edge = min(min(f.x, 1. - f.x), min(f.y, 1. - f.y));
        float glow = (exp(-dd * dd / (re * re)) * (r * r) / (re * re) + .08 * exp(-dd / (re * 2.))) * smoothstep(0., ${g(MOTE_EDGE)}, edge);
        float fade = sat((D - 1.2) / 2.) * sat((16.2 - D) / 4.);
        float tw = .6 + .4 * sin(iTime * (2. + 3. * h) + h * 50.);
        acc += mix(aphexColA, aphexColB, hash11(h * 3.3)) * glow * fade * tw * hf * (1. + 1.5 * aphexKick * aphexInt);
    }
    return acc * 1.4;
}

// Aphex: what a ray sees above the ground: the monument (and its halo) or z0rg's sky.
vec3 sky(vec3 ro, vec3 rd)
{
    float tm = traceMon(ro, rd, 200.);
    if (tm > 0.)
    {
        vec3 p = ro + rd * tm;
        return shadeMon(p, rd, monNorm(p));
    }
    return getEnv(rd) + monHalo(ro, rd);
}

vec3 rdr(vec2 uv)
{
    vec3 col = vec3(0.);

    float t = uCam.x;
    vec3 ro = vec3(sin(t)*5.,uCam.y+sin(iTime*.25)*.2,cos(t)*5.+sin(iTime*.25));
    // Aphex: z0rg looked at the origin, 5 units away, so his sideways bob turned the view by up to 11 degrees,
    // which his wide lens turns into a badly skewed logo. Looking at the monument instead keeps the logo square
    // and makes the bob a gentle sideways drift; uAimY gives each view z0rg's pitch.
    vec3 ta = vec3(MON_X,uAimY,0.);
    vec3 rd = normalize(ta-ro);

    rd = getCam(rd, uv);
    gCamX = ro.x;
    float d = 100.;
    vec3 res = trace(ro, rd, 128);
    float tm = traceMon(ro, rd, res.y > 0. ? res.y : 200.);
    float haze = 1.;

    if (tm > 0.)
    {
        d = tm;
        haze = .2;    // Aphex: the monument stands in front of the haze, so its lowest bars stay readable
        vec3 p = ro + rd * tm;
        col = shadeMon(p, rd, monNorm(p));
    }
    else if (res.y > 0.)
    {
    d = res.y;
        vec3 p = ro+rd*res.y;
        vec3 n = getNorm(p, res.x);
        col = getMat(res, rd, p, n);
        float move = p.x+iTime;
        float river = (abs(p.z-sin(move*1.)*.5-sin(move*.5)*2.)-1.5);
        float spec = mix(.25,1.,1.-sat(river*400.));
        float gloss = mix(.5,.05, 1.-sat(river*400.));
        // Aphex: the river ripples (more with the bass)
        vec2 rp = vec2(move * 1.5, p.z * 4.);
        vec2 rip = vec2(texture(iChannel2, rp * .02).x, texture(iChannel2, rp * .02 + .37).x) - .5;
        n = normalize(n + vec3(rip.x, 0., rip.y) * (.006 + .015 * sat(aphexBass)) * (1. - sat(river * 400.)));
        vec3 refl = normalize(reflect(rd, n)+gloss*(vec3(rand(), rand(), rand())-.5));
        vec3 reflec = sky(p+n*0.01, refl) + motes(p, refl, 40.);
        float gridrep = 1.;
        vec2 griduv = vec2(move, p.z);
        griduv = mod(griduv+gridrep*.5,gridrep)-gridrep*.5;
        float gridth = .001;
        float grid = min(abs(griduv.x)-gridth, abs(griduv.y)-gridth);
        // Aphex: a wave of light runs away down the grid on every kick
        float wave = exp(-abs(res.y - uMood.x * 9.) * 1.2) * exp(-uMood.x * .5) * aphexInt;
        vec3 gcol = tone(vec3(0.220,0.800,0.412), aphexColB);
        // Aphex: its own exit and entrance: the grid is lit beyond a soft front that runs from the horizon to the
        // camera as the planet rises (and back as night falls); behind the camera, all lit, while it simply plays
        float lit = sat((res.y - uNight.z) / ${g(GRID_EDGE)});
        col += sat(river*400.)*gcol*(1.-sat(grid*40.))*(1.-sat(res.y/${g(GRID_FAR)})) * (1. + 2.5 * wave) * lit;
        col += sat(river*400.)*gcol*(1.-sat(grid*12.))*wave*.6*(1.-sat(res.y/18.)) * lit;
        col += reflec*spec;
    }
    else
        col = sky(ro, rd);
    col += motes(ro, rd, d);
    // Aphex: at night the haze is all but gone and the horizon is a thin line of light (the dawn's first)
    col += haze*toneBg(vec3(0.816,0.541,1.000), aphexColC)*(1.-sat(exp(-d*0.2+.5)))*sat(rd.y*1.+.5) * (1. - .85 * uNightHz);
    col += haze*toneBg(vec3(1.000,0.314,0.141), aphexColB)*(1.-sat(exp(-d*0.2+1.5)))*sat(rd.y*3.+.5) * (1. - uNightHz);

    col += haze*toneAcc(vec3(0.302,0.698,1.000), aphexColA)*pow(1.-sat(abs((rd.y-.05)*15.)),2.)*(1.-sat(abs(rd.z))) * (1. - .7 * uNightHz);
    return col;
}

void mainImage( out vec4 fragColor, in vec2 fragCoord )
{
    // Aphex: a sub-pixel jitter each frame; z0rg's own blend with the last frame turns it into anti-aliasing
    float jf = float(iFrame % 64);
    vec2 jit = vec2(hash11(jf * 1.37 + .1), hash11(jf * 2.71 + .3)) - .5;
    vec2 uv = (fragCoord.xy+jit-.5*iResolution.xy)/iResolution.xx;
    seed=texture(iChannel2,uv).x;
    seed+=fract(float(iFrame)*.6180339);
    vec3 col = rdr(uv);
    col *= 1.-sat(length(uv*1.25));   // Aphex: z0rg's vignette at 1.5, eased because the page adds its own
    col = pow(max(col, 0.), vec3(1.2));

    // Aphex: this feedback reads its own last frame, so one bad value would stay forever: both sides are kept in range
    // (the maths above is guarded at its sources; min and max also drop a NaN on Metal and D3D11)
    col = clamp(col, 0., 64.);
    // (and on the first frame after the kit clears the targets, on entry or a resize, there is no last frame yet)
    vec3 prev = iFrame == 0 ? col : clamp(texture(iChannel0, fragCoord.xy/iResolution.xy).xyz, 0., 64.);
    col = mix(col, prev,.5);

    fragColor = vec4(col,1.0);
}
`;

const IMAGE = String.raw`
// This work is licensed under the Creative Commons Attribution-NonCommercial-ShareAlike 3.0
// Unported License. To view a copy of this license, visit http://creativecommons.org/licenses/by-nc-sa/3.0/
// or send a letter to Creative Commons, PO Box 1866, Mountain View, CA 94042, USA.
// =========================================================================================================

void mainImage( out vec4 fragColor, in vec2 fragCoord )
{
    vec2 uv = fragCoord.xy/iResolution.xy;

    vec3 col = pow(texture(iChannel0, uv).xyz,vec3(1.3));
    col += pow(texture(iChannel0, uv).xyz,vec3(.9))*.35;

    fragColor = vec4(col,1.0);
}
`;

// Camera per phrase (Frame.variant): orbit angle, height, lens, roll, aim height. The first is z0rg's own view
// (his pitch: 5.7 degrees up); the orbit stays within a few degrees of his so the logo is never skewed.
const CAMS: number[][] = [
  [4.68, -1.5, 5.0, 0.0, -5.6],    // z0rg's view down the river
  [4.72, -0.6, 3.8, 0.035, -11.5], // low, skimming the water, a longer lens: the whole planet, a bigger logo
  [4.64, -3.2, 5.6, -0.025, 2.5],  // high and wide, looking down: the grid and the river from above
  [4.8, -1.1, 4.4, 0.03, -7.0],    // a little to the side, rolled
];

export function chillwavePlanet(): ShadertoyScene {
  const cam = new THREE.Vector4(4.68, -1.5, 5, 0);
  const mood = new THREE.Vector4(8, 0, 0.6, 99);
  const move = new THREE.Vector4(0, 0, 0, 0);
  let lastT = -1;
  let kickAge = 8;
  let phraseAge = 99;
  let lastVar = -1;
  let light = 0;
  let palAmt = 0.6;
  let spin = 0, turn = 0, turnLeft = 0, stripes = 0;
  const fill = { value: 0.6 };
  const aim = { value: -5.6 };
  const FILLS = [0.5, 0.1, 1.0];
  const night = new THREE.Vector4(0, 0, -GRID_EDGE, 0);
  const nightHz = { value: 0 };

  const scene = new ShadertoyScene({
    name: 'Chillwave Planet',
    kind: 'break',
    bloom: 0,
    time: 'travel',
    common: COMMON,
    uniforms: { uCam: { value: cam }, uMood: { value: mood }, uMove: { value: move }, uFill: fill, uAimY: aim, uNight: { value: night }, uNightHz: nightHz },
    passes: [
      {
        id: 'A', glsl: BUF_A,
        channels: {
          0: { source: 'A' },
          2: { source: 'grey-noise-medium', filter: 'linear', wrap: 'repeat' },
        },
      },
      { id: 'image', glsl: IMAGE, channels: { 0: { source: 'A' } } },
    ],
    onFrame(f: Frame) {
      const a = f.audio;
      const bps = Math.max(0, a.bpm) / 60;
      const dt = Math.max(0, f.dt);
      const v = ((f.variant % CAMS.length) + CAMS.length) % CAMS.length;
      const c = CAMS[v];
      // the director starts a scene's clock at exactly 0 on the frame it enters
      const entered = f.t === 0 || f.t < lastT || lastT < 0;
      lastT = f.t;
      if (entered) {
        kickAge = 64; phraseAge = 1e4; light = 0; turnLeft = 0;
        cam.set(c[0], c[1], c[2], c[3]);
        aim.value = c[4];
        lastVar = f.variant;
        palAmt = f.variant % 2 === 0 ? 0 : 0.6;
        fill.value = FILLS[((f.variant % 3) + 3) % 3];
      }
      // glide to the phrase's camera (time constant about 1.4 s)
      const k = 1 - Math.exp(-dt * 0.7);
      cam.x += (c[0] - cam.x) * k;
      cam.y += (c[1] - cam.y) * k;
      cam.z += (c[2] - cam.z) * k;
      cam.w += (c[3] - cam.w) * k;
      aim.value += (c[4] - aim.value) * k;
      if (f.variant !== lastVar) { lastVar = f.variant; phraseAge = 0; move.w = (move.w + 1.618) % 97; }
      phraseAge = Math.min(phraseAge + dt * bps, 1e4);
      if (a.onKick) kickAge = 0; else kickAge = Math.min(kickAge + dt * bps, 64);
      light += ((a.kick * 0.8 + a.beat * 0.4) * a.intensity - light) * Math.min(1, dt * 12);
      palAmt += ((f.variant % 2 === 0 ? 0 : 0.6) - palAmt) * Math.min(1, dt * 0.5);
      fill.value += (FILLS[((f.variant % 3) + 3) % 3] - fill.value) * Math.min(1, dt * 0.5);
      const travelRate = Math.min(1, 0.12 + 0.9 * a.intensity);
      spin = (spin + dt * 0.02 * travelRate) % SPIN_WRAP;
      // the rays turn one notch on each bar, eased over about half a beat
      if (a.onBar) turnLeft += 0.09;
      const step = turnLeft * Math.min(1, dt * 5);
      turnLeft -= step;
      turn = (turn + step + dt * 0.01) % TURN_WRAP;
      stripes = (stripes + dt * bps * 0.25 * travelRate) % SCAN_WRAP;
      mood.set(kickAge, light, palAmt, phraseAge);
      move.set(spin, turn, stripes, move.w);
      // Its own exit and entrance: a pure function of this frame's exit / arrive, with no state of its own (so a
      // change that runs back draws the way it came, and leaves the show as if it had never moved)
      nightHz.value = nightUniforms(1 - nightOf(f), night);
    },
  });
  // Its own exit and entrance (transitions-interface.md). A break show: it comes in at a breakdown, slowly, as the
  // planet rises out of the night (16 beats, after a fade into the night); it comes back the same way, quickly, on a
  // return, and at a phrase from another rest show. When the kick is back night falls in 3 beats, down to light on
  // black (the logo's neon, the stars), which the next show comes up under (an add); at a phrase, a fade.
  // (A drop never brings a rest show in, and a rest show does not leave at a breakdown.)
  const s: Scene = scene;
  s.moves = {
    arrive: { break: { own: 16, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
    exit: { return: { own: 3, under: 'add' }, phrase: { own: 4, under: 'fade' } },
  };
  return scene;
}
