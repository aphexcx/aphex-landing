// Liquid Metal: grown from 'Liquid metal pour' by JJCreate, shadertoy.com/view/sXy3Wd (its ripples, swell, studio
// and oil film, through the Shadertoy kit). A pool of iridescent liquid metal that is a real surface: it swells,
// splashes, stands up in spikes, leaps in a crown and rolls like a sea, and the Aphex logo lives in it.
//
// Its story, one drop (story.ts names the chapters; each is a state that holds as long as the music stays):
//   intro      a black, still mirror; drops fall one at a time, and their rings run out over it
//   groove     the pool wakes: every kick is a splash that throws beads, small chrome letters stand in the shallows
//   breakdown  down close to the surface: drops fall in slow motion, the oil's colours slide over the metal, and a
//              photographed dawn grows over the horizon; seen from above the letters melt away for a while
//   build      the metal stands up in thousands of spikes, taller every bar, leaning in to the middle, where a great
//              drop gathers in the air
//   drop       it falls: a crown of metal as wide as the screen, and the giant letters rise inside it, dripping
//   peak       a storm at sea, in chrome: heavy waves round the giant letters, spikes that dance on the kick, and
//              horses of the same metal that ride the great waves in (liquid-metal-horses.ts); every second great wave
//              goes over the letters and takes them down, and a horse rears up in their place until they come back
//   outro      the sea lies down, the letters melt until only their outline shows on it; now and then one more drop
//
// Its own exit and entrance, in any chapter: the metal drains away to the middle of the pool, and pours back out
// from there across the pool's bare floor. Coming in at the start of a track, it spreads from the intro's first drop.
//
// The passes: A the ripples (a wave equation on a grid), B the metal's height baked for the ray march, C the picture
// (the metal, the letters, everything in the air, traced), Image the lens (depth of field, edges, tone).

import * as THREE from 'three';
import { LETTERS } from '../logo';
import { Frame, Moves } from '../scene';
import { Stock } from '../stock';
import { Chapter, Story } from '../story';
import { LiquidMetalHint } from './liquid-metal-hint';
import { Herd, HORSES } from './liquid-metal-horses';
import { pageRenderer } from './kit';
import { ShadertoyScene } from './shadertoy-kit';

// logo.ts's polygons as GLSL for the trace: every corner in one array, one distance call per polygon.
const LOGO_POLY_DECL: string = (function () {
  const pts: string[] = [];
  let most = 0;
  LETTERS.forEach(function (letter) {
    letter.forEach(function (poly) {
      most = Math.max(most, poly.length);
      poly.forEach(function (pt) { pts.push('vec2(' + pt[0].toFixed(2) + ', ' + pt[1].toFixed(2) + ')'); });
    });
  });
  return '#define LPOLY_MAX ' + most + '\nconst vec2 LPOLY[' + pts.length + '] = vec2[' + pts.length + '](' + pts.join(', ') + ');';
})();
const LOGO_POLY_CALLS: string = (function () {
  const calls: string[] = [];
  let at = 0;
  LETTERS.forEach(function (letter) {
    letter.forEach(function (poly) {
      calls.push('    d = min(d, sdPolySvg(p, ' + at + ', ' + poly.length + '));');
      at += poly.length;
    });
  });
  return calls.join('\n');
})();

const PUSHES = 16; // most pushes into the ripples in one frame
const KICKS = 4;   // splashes in the air at once: kicks 0.22 s apart and more each have their whole splash (see spent)
const FALLS = 2 + KICKS; // drops with a body: two that fall by themselves, those thrown up by the last kicks
const DRIPS = 18, SPRAY = 24; // beads that run off the letters, and those off the crown
const MANES = 9; // beads a horse throws off as it breaks through
const BEADS = 10 * KICKS + SPRAY + DRIPS + MANES * HORSES + 1; // room for every bead there can be at once (ten a splash), so none is ever left out

// ---- Common: the numbers the scene sets, and the metal's height (Buffer B bakes it, the trace shades by it) ----
const COMMON = String.raw`
#define FLOW .23          // how fast the slow swell moves
#define SPIN .04          // how fast the studio lights turn
#define DAMP .992         // ripple fade, closer to 1 = longer
#define BRUSH 6.          // a push's size, in the original's pixels
#define TAU 6.2831853

float h21(vec2 p){ vec3 q = fract(p.xyx*.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }

uniform float lmSpin;    // the studio lights' turn, radians (a step on every bar)
uniform float lmLift;    // the lights' beat lift
uniform float lmSweep;   // a light sweeps across the letters once a bar: -1 .. 1
uniform float lmRainbow; // how much of the original's rainbow film is mixed into the palette's
uniform float lmFlow;    // how far the metal has streamed, as drawn (set by the scene: never back)
uniform float lmPulse;   // the beat in the light bars
uniform float lmDawn;    // the breakdown's light along the horizon, that grows for as long as it lasts
uniform float lmShade;   // how dark it is behind the standing letters, so they stand out
uniform float lmThump;   // the letters thump: > 0 on the frame a bar starts (and at the drop)
uniform vec4 lmCam;      // pitch from straight down, yaw, distance, look-at y
uniform vec3 lmCamB;     // look-at x, look-at z, roll
uniform vec4 lmSea;      // the swell's height, the storm's, the spikes', how far out the spikes stand
uniform vec4 lmSpike;    // the spikes: lean to the middle, spacing, the kick in them, 1 = only on the sea's crests
uniform vec4 lmLetA;     // the letters: half width, stand (0 lying in the pool, PI/2 upright), height of their middle, melt
uniform vec4 lmLetB;     // the letters' back and front (their own z), wet, their light
uniform vec4 lmCrown;    // the crown: radius, height, flare, thickness
uniform vec4 lmRing;     // the great wave: radius, height, width; the crater's depth
uniform vec4 lmWave;     // the great wave of a phrase: where (across it), height, width, its direction
uniform vec4 lmGiant;    // the great drop: where, radius (0: none)
uniform vec4 lmLight;    // the studio: lamps, the glow round the horizon, the oil's soft lights, the storm's clouds
uniform vec4 lmBolt;     // lightning: azimuth, strength, its shape's seed; w = the drop's flash
uniform vec4 lmOut;      // the letters' outline on the water: half width, strength; z = the light bars round the horizon;
                         // w = the live beat's phase
uniform vec4 lmTune;     // the slope the light sees (x the real one), dust, haze, the kick's light
uniform vec2 lmPost;     // depth of field: strength, distance in focus
uniform vec4 lmBake;     // Buffer B: its middle in the pool; the march's step off the spikes; the highest the metal reaches
uniform vec4 lmFall[${FALLS}];  // drops with a body: where, age (0 = it hits; its own unit), size (0: none)
uniform int lmFalls;            // how many of them there are to look at: up to the last one with anything of it left
uniform vec4 lmPush[${PUSHES}]; // pushes into the ripples this frame: where, how hard, how wide
uniform int lmPushes;
uniform vec4 lmBead[${BEADS}];  // beads in the air: where, radius
uniform int lmBeads;
uniform vec4 lmFront;    // its own exit and entrance: x = how far out from the middle the metal reaches, y = the
                         // width of its edge (both shares of what the camera sees; x >= 2: all of it, no move of
                         // mine), z = the farthest the camera sees, in pool units, w = it wells up from under the
                         // letters' midline, pool x -w .. w (0: from one spot)

uniform sampler2D lmDawnSky;  // the clouds of a sunrise, 150 by 32 degrees: .5 is the sky's own glow, more a lit cloud, less a dark one
uniform sampler2D lmStormSky; // a storm's clouds, 140 by 40 degrees
uniform sampler2D lmHerd;     // the horses as the camera sees them: the way the surface looks (as long as light reaches it), how far off
uniform int lmHerds;          // how many of them there are (0: none to look for)
uniform vec4 lmHump[${HORSES}];    // the metal they push up: where, how high, how wide

#define SIM_H 600.       // the ripple grid's height in texels, whatever the screen's size
#define SIM_EXT 1.       // it covers pool y -1 .. 1 (x by the screen's aspect)

// The ripple grid sits in the corner of Buffer A, so it is the same grid at every screen size.
vec2 simSize(){ float h = min(SIM_H, iResolution.y); return floor(vec2(h*iResolution.x/iResolution.y, h)); }

float noise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    f = f*f*(3. - 2.*f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.), f.x), f.y);
}
float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.)/k; return min(a, b) - h*h*k*.25; }

// ---- the letters: chrome, lying in the pool or standing in it, their edges rounded ----
// a point in the letters' own frame: x along the logo, y up its face, z out of its face
vec3 toLet(vec3 p){ float c = cos(lmLetA.y), s = sin(lmLetA.y); p.z -= lmLetA.z; return vec3(p.x, p.y*c + p.z*s, p.z*c - p.y*s); }
vec3 fromLet(vec3 v){ float c = cos(lmLetA.y), s = sin(lmLetA.y); return vec3(v.x, v.y*c - v.z*s, v.y*s + v.z*c); }
// melting: each column of the letters sags by its own length
vec2 sag(vec2 q){
    if(lmLetA.w <= 0.) return q;
    // slow round bellies, each stroke's lower edge a little ahead of its upper one
    float x = q.x/lmLetA.x, y = q.y/lmLetA.x;
    return q + vec2(.012*lmLetA.w*lmLetA.x*sin(y*21. + x*5.), lmLetA.w*lmLetA.x*(.05 + .035*sin(x*11. + 1.) + .03*sin(x*6.3 + y*7. + 2.) + .015*sin(x*23.)));
}
float letSolid(float ld, float z){
    float S = lmLetA.x, rb = .034*S, mid = .5*(lmLetB.x + lmLetB.y), hz = .5*(lmLetB.y - lmLetB.x);
    // faces pillowed a little, so they catch the studio's lights across their width
    vec2 w = vec2(ld + rb - lmLetA.w*.012*S, abs(z - mid) - hz - .009*S*smoothstep(0., -.03*S, ld) + rb);
    return min(max(w.x, w.y), 0.) + length(max(w, 0.)) - rb;
}
// The letters' exact outline, for every surface it shapes: the logo's field has 8-bit steps and is smeared past its box.
${LOGO_POLY_DECL}
// distance to the polygon LPOLY[o .. o+n-1], negative inside (iq's crossing-number polygon distance)
float sdPolySvg(vec2 p, int o, int n){
    float d = 1e9, s = 1.;
    for(int k = 0; k < LPOLY_MAX; k++){
        if(k >= n) break;
        int i = o + k, j = o + (k == 0 ? n - 1 : k - 1);
        vec2 e = LPOLY[j] - LPOLY[i], w = p - LPOLY[i];
        vec2 b = w - e*clamp(dot(w, e)/dot(e, e), 0., 1.);
        d = min(d, dot(b, b));
        bvec3 c = bvec3(p.y >= LPOLY[i].y, p.y < LPOLY[j].y, e.x*w.y > e.y*w.x);
        if(all(c) || all(not(c))) s = -s;
    }
    return s*sqrt(d);
}
// The letters' exact outline, for their surface and its normal: the field's 8-bit steps would band the light on
// the bevels. Metal still runs down them while they are wet.
float sdLogoExact(vec2 q){ // in the logo's units, as aphexLogoDist
    vec2 p = vec2(q.x*600. + 600., 150. - q.y*600.); // to SVG units
    float d = 1e9;
${LOGO_POLY_CALLS}
    return d/600.;
}
// how far a spot of the still metal is from the letters
float letPool(vec2 q){
    vec3 l = toLet(vec3(q, 0));
    float S = lmLetA.x;
    vec3 b = abs(l - vec3(0, 0, .5*(lmLetB.x + lmLetB.y))) - vec3(S, S*(.2 + .15*lmLetA.w), .5*(lmLetB.y - lmLetB.x));
    float far = length(max(b, 0.));
    return far > .12 ? far : mix(letSolid(sdLogoExact(sag(l.xy)/S)*S, l.z), far, smoothstep(.07, .12, far)); // far off, their box will do
}
// how far a spot of the water is from the outline the letters leave on it (past their box, from the box)
float outline(vec2 q){
    q /= lmOut.x;
    float far = length(max(abs(q) - vec2(1., .2), 0.));
    return (far > .16 ? far : mix(sdLogoExact(q), far, smoothstep(.10, .16, far)))*lmOut.x;
}
// distance to the letters for the march, a point in their own frame (the field is near enough to find them by)
float sdLet(vec3 l){ return letSolid(aphexLogoDist(sag(l.xy)/lmLetA.x)*lmLetA.x, l.z); }

// ---- its own exit and entrance: the metal drains into the middle of the pool and pours back out from there ----
#define POUR_LOBE .22   // how far the swell's folds push the metal's front out (pool units): it flows in lobes
#define SWELL_MAX .93   // the swell's highest (.6 + .25 + .08): pourWet(q, SWELL_MAX) is the metal SURELY at q
// how far out a spot lies from where the metal wells up, as the vector from the nearest point of the midline
vec2 pourOut(vec2 q){ return vec2(max(abs(q.x) - lmFront.w, 0.)*sign(q.x), q.y); }
// how much metal lies at q, the swell there h0: 1 where the front has passed it. A spot past what the camera sees
// counts as at its edge, so it is metal with the rest.
float pourWet(vec2 q, float h0){
    return smoothstep(0., 1., (lmFront.x - min((length(pourOut(q)) + POUR_LOBE*h0)/lmFront.z, 1.))/lmFront.y);
}

// ---- the metal's height ----
// slow swell, warped so it pools and folds: 0 .. .93
float swell(vec2 p, float t){
    vec2 q = vec2(noise(p + t*.3), noise(p + 5.2 - t*.2));
    p += 1.6*q;
    return noise(p*1.3 + t*.1)*.6 + noise(p*2.7 - t*.15)*.25 + noise(p*5.3)*.08;
}
float crest(float x){ return 2.*pow(max(.5 + .5*x, 0.), 1.8) - 1.; } // clamped: a hair under 0 has no power
// the storm: three long waves that cross, sharper at their crests than in their troughs, about -1 .. 1
float storm(vec2 q){
    float t = lmFlow*.42;
    vec2 w = q + .10*vec2(sin(q.y*2.3 + t*.9), sin(q.x*1.9 - t*.7));
    return .56*crest(sin(dot(w, vec2(.36, -.93))*5.6 + t*2.3))
         + .30*crest(sin(dot(w, vec2(-.83, -.55))*8.7 + t*2.9 + 1.7))
         + .14*crest(sin(dot(w, vec2(.94, -.34))*14.1 + t*3.9 + 4.));
}
// the spikes, as a magnet pulls them out of a black liquid: a honeycomb of sharp cones whose tips lean to the
// middle. How high at q, in their own height; w: the sea there
float spikes(vec2 q, float w, out float A){
    float R = length(q);
    A = smoothstep(lmSea.w, lmSea.w*.5, R)*mix(1., .42, smoothstep(.1, 1.5, R));
    A *= mix(1., smoothstep(-.1, .75, w), lmSpike.w);
    // in the storm none stand before the letters
    A *= 1. - lmSpike.w*smoothstep(1.45, 1.05, abs(q.x)/lmLetA.x)*smoothstep(-.75, -.5, q.y)*smoothstep(.12, .02, q.y);
    if(A < .004) return 0.;
    // the honeycomb has faults, as the real one has
    vec2 g = (q + .55*lmSpike.y*(vec2(noise(q*5.), noise(q*5. + 17.)) - .5))/lmSpike.y;
    const vec2 r = vec2(1, 1.7320508);
    vec2 a = mod(g, r) - .5*r, b = mod(g - .5*r, r) - .5*r;
    vec2 v = dot(a, a) < dot(b, b) ? a : b, id = g - v;
    v *= 2.; // 1 = the cell's edge
    float rnd = h21(floor(id*2. + .5) + 3.7);
    // the cone from the tip (moved off the cell's middle) to the cell's round edge: g = 0 at the tip, 1 at the edge
    vec2 tip = -q/max(R, .06)*lmSpike.x*.62, u = v - tip;
    float au = dot(tip, u), k = 1. - dot(tip, tip);
    float c = (au + sqrt(au*au + k*dot(u, u)))/k;
    c = 1. - min((sqrt(c*c + .006) - .0775)/.926, 1.);
    return A*(.55 + .7*rnd + lmSpike.z*(.35 + .65*fract(rnd*7.3)))*(c*c*(.35 + .65*c));
}
float ripple(vec2 q){ // the ripples, from the grid in the corner of Buffer A; none past its edge
    vec2 S = simSize();
    float tpu = S.y/(2.*SIM_EXT);
    vec2 inGrid = .5*S/tpu - abs(q);
    float in1 = smoothstep(.04, .3, min(inGrid.x, inGrid.y));
    if(in1 <= 0.) return 0.;
    // a smooth curve through the grid (a cubic B-spline in four taps): straight lines between its texels would crease
    // every reflection
    vec2 st = q*tpu + .5*S - .5, i = floor(st), f = st - i, f2 = f*f, f3 = f2*f;
    vec2 w1 = (4. - 6.*f2 + 3.*f3)/6., w3 = f3/6., g0 = (1. - 3.*f + 3.*f2 - f3)/6. + w1, g1 = 1. - g0;
    vec2 a = (i - .5 + w1/g0)/iResolution.xy, b = (i + 1.5 + w3/g1)/iResolution.xy;
    return in1*mix(mix(texture(iChannel0, b).x, texture(iChannel0, vec2(a.x, b.y)).x, g0.x),
                   mix(texture(iChannel0, vec2(b.x, a.y)).x, texture(iChannel0, a).x, g0.x), g0.y);
}
// The metal's height at q (iTime here is the set's travel: it slows right down in breakdowns).
// ld: how far the letters are at the water; h0: the swell's own value, for the oil film; sp: the spikes' share;
// st: how much spikes can stand here (the march takes smaller steps there)
float poolH(vec2 q, out float ld, out float h0, out float sp, out float st){
    ld = letPool(q);
    float free = smoothstep(0., .1, ld);
    h0 = swell((q + vec2(0, lmFlow*.03))*2.2, iTime*FLOW);
    float h = lmSea.x*(h0 - .45)*(.3 + .7*free);
    float w = 0.;
    sp = 0.; st = 0.;
    if(lmSea.y > 0.){
        w = storm(q);
        // the waves break on the letters: they climb them
        h += lmSea.y*(w + .5*max(w, 0.)*exp(-max(ld, 0.)/.05));
        h += lmSea.y*.10*(noise(q*9. + vec2(lmFlow*.2, -lmFlow*.5)) - .5);
        if(lmWave.y > 0.){ // steeper before than behind, and never quite straight
            float x = dot(q, vec2(sin(lmWave.w), cos(lmWave.w))) + .05*sin(q.x*4. + lmFlow*.3) - lmWave.x;
            x /= lmWave.z*(x < 0. ? .7 : 1.3);
            float b = exp(-x*x);
            h += lmWave.y*b; w += 1.4*b*smoothstep(0., .08, lmWave.y);
        }
    }
    if(lmSea.z > 0.){ sp = spikes(q, w, st)*(.25 + .75*smoothstep(0., .06, ld)); h += lmSea.z*(sp + 1.25*(1. - lmSpike.w)*exp(-dot(q, q)/.055)); } // and the build draws it up to the great drop
    // the drop's great wave, and the crater behind it
    float R = length(q);
    if(lmRing.y > 0.){ float x = (R - lmRing.x)/lmRing.z; h += lmRing.y*exp(-x*x); }
    if(lmRing.w > 0.) h -= lmRing.w*(1. - smoothstep(.3, 1., R/max(lmCrown.x, .05)));
    // drops that hit: a pit, and the swell that runs out of it (the crown on it: see thin)
    for(int i = 0; i < ${FALLS}; i++){
        if(i >= lmFalls) break;
        vec4 f = lmFall[i];
        if(f.w <= 0. || f.z <= 0. || f.z > 3.) continue;
        vec2 d = q - f.xy;
        float r = length(d)/f.w;
        if(r > 9.) continue;
        float rr = .9 + 2.1*sqrt(f.z);
        h -= f.w*.9*exp(-r*r*.7)*sin(3.1416*min(f.z/.8, 1.));
        h += f.w*.5*exp(-(r - rr)*(r - rr)*5.)*exp(-f.z*1.6)*smoothstep(0., .12, f.z);
    }
    // the metal the horses push up
    for(int i = 0; i < ${HORSES}; i++){
        if(lmHerds == 0) break;
        vec4 u = lmHump[i];
        vec2 d = (q - u.xy)/u.w;
        h += u.z*exp(-dot(d, d));
    }
    h += .0045*ripple(q);
    // the meniscus: the metal climbs the letters' sides
    h += .012*exp(-max(ld, 0.)/.012);
    // the outline the letters leave on the water
    if(lmOut.y > 0.){ float o = outline(q); h += .002*lmOut.y*exp(-o*o/.00008); }
    // its own exit and entrance: the metal ends in a rounded lip; past it the pool's bare floor
    if(lmFront.x < 2.) h = mix(-.03, h, pow(pourWet(q, h0), .45));
    return h;
}

// Buffer B holds the heights: finest where the camera looks, out to the horizon at its edges
#define BAKE_K vec2(1.5, .8)
vec2 bakeUV(vec2 q){ q -= lmBake.xy; return .5 + .5*q/(abs(q) + BAKE_K); }
vec2 bakeQ(vec2 uv){ vec2 s = clamp(2.*uv - 1., -.985, .985); return lmBake.xy + BAKE_K*s/(1. - abs(s)); }
`;

// ---- Buffer A: the ripples. x = height, y = last height ----
const BUF_A = String.raw`
void mainImage(out vec4 o, in vec2 fc){
    vec2 S = simSize();
    if(fc.x > S.x || fc.y > S.y){ o = vec4(0); return; }
    ivec2 ip = ivec2(fc), m = ivec2(S) - 1;
    vec2 c = texelFetch(iChannel0, ip, 0).xy;
    float n = texelFetch(iChannel0, clamp(ip + ivec2(1, 0), ivec2(0), m), 0).x
            + texelFetch(iChannel0, clamp(ip - ivec2(1, 0), ivec2(0), m), 0).x
            + texelFetch(iChannel0, clamp(ip + ivec2(0, 1), ivec2(0), m), 0).x
            + texelFetch(iChannel0, clamp(ip - ivec2(0, 1), ivec2(0), m), 0).x;
    float h = (n*.5 - c.y)*DAMP;
    h = mix(h, n*.25*DAMP, .07); // heavy metal: the finest ripples die first, so a ring runs out clean
    float tpu = S.y/(2.*SIM_EXT);   // texels per pool unit
    float br = BRUSH*tpu/450.;      // the brush, scaled from the 450-pixel editor it was tuned in
    vec2 q = (fc - .5*S)/tpu;       // this texel in the pool
    // its own exit and entrance: every push lands only where the metal surely is (none on the bare floor, so no
    // ripple waits there for the metal to come); 1 while no move of mine plays
    float sure = 1.;
    if(lmFront.x < 2.) sure = pourWet(q, SWELL_MAX);
    // the pushes: kicks, drops, beads that land
    for(int i = 0; i < ${PUSHES}; i++){
        if(i >= lmPushes) break;
        vec4 u = lmPush[i];
        vec2 d = (q - u.xy)*tpu;
        h -= sure*u.z*exp(-dot(d, d)/(br*br*u.w));
    }
    // the letters thump: a broad logo-shaped swell runs out from them
    float ld = letPool(q);
    if(lmThump > 0.){
        float x = ld*tpu/9. - 1.;
        h -= sure*lmThump*exp(-x*x);
    }
    // the letters are solid: the metal pours around them
    h *= smoothstep(0., 1.5/tpu, ld);
    // the grid's border soaks waves up, so nothing bounces off its edge
    float de = min(min(fc.x, S.x - fc.x), min(fc.y, S.y - fc.y));
    h *= mix(.93, 1., smoothstep(0., 48., de));
    o = vec4(h, c.x, 0, 1);
}
`;

// ---- Buffer B: the metal's height, baked for the march: height, the march's step there, the swell, the spikes ----
const BUF_B = String.raw`
void mainImage(out vec4 o, in vec2 fc){
    float ld, h0, sp, st;
    float h = poolH(bakeQ(fc/iResolution.xy), ld, h0, sp, st);
    // the march's step: a share of the height over the metal, as steep as the metal can be here
    o = vec4(h, mix(lmBake.z, .2, smoothstep(0., .02, st*lmSea.z)), h0, sp);
}
`;

// ---- Buffer C: the picture, before the lens. rgb = light, a = how far away ----
const BUF_C = String.raw`
// iChannel0 = Buffer A, iChannel1 = Buffer B

// ---- the studio: strip lights, a soft box and a ring overhead; a storm's sky; the oil's soft lights ----
// the page's palette as display colours
vec3 disp(vec3 c){ return pow(max(c, 0.), vec3(1./2.2)); }
// oil film, colour from how thick it is: the live palette's three colours, with some of the original's rainbow
vec3 film(float th){
    vec3 w = .5 + .5*cos(6.2832*(th - vec3(0., 1./3., 2./3.)));
    w *= w;
    vec3 pc = (disp(aphexColA)*w.x + disp(aphexColB)*w.y + disp(aphexColC)*w.z)/(w.x + w.y + w.z);
    vec3 rb = .6 + .4*cos(6.2832*(th + vec3(0, .33, .67)));
    return mix(pc, rb, lmRainbow);
}
// How wide an angle of the studio this pixel sees, radians: where the metal curves tightly a line of light shrinks far
// below a pixel and would sparkle as the metal moves, so each light is drawn as wide as the pixel sees it, and as much
// dimmer. And how bright the light bars are seen (their mirror image is never brighter than they are).
float gBlur = 0., gBars = 1.;
float gSky = 1.; // the storm's clouds: a little brighter where one looks at them than in the mirror
float lamp(float e, float x){ float w = e + gBlur*.5; return smoothstep(w, 0., x)*e/w; }
#define DAWN_FINE 1.7  // how much smaller than life the clouds stand: low over the pool one sees only the sky's lowest ten degrees
#define STORM_FINE 1.6
// a photographed sky at a place of its own (x: radians from its middle, y: up from the horizon, both in its own scale):
// as sharp as this pixel sees it; past its sides it comes back mirrored
float skyAt(sampler2D sky, vec2 a, vec2 size, float scale){
    vec2 u = vec2(a.x/size.x + .5, 1. - a.y/size.y);
    u.x = abs(mod(u.x + 1., 2.) - 1.);
    float px = float(textureSize(sky, 0).x)/size.x*scale;
    return textureLod(sky, vec2(u.x, clamp(u.y, .002, .998)), log2(max(px*max(gBlur, .6/iResolution.y), 1.))).r;
}
vec3 env(vec3 r){
    vec2 s = r.xy/(1. + max(r.z, -.9));
    float a = iTime*SPIN*TAU + lmSpin, c0 = cos(a), s0 = sin(a);
    vec2 s1 = s;
    s = mat2(c0, s0, -s0, c0)*s;
    float l = length(s);
    vec3 c = vec3(.05, .055, .07)*(.3 + .7*lmLight.y);
    c += lmLight.y*(vec3(.6, .65, .75)*smoothstep(.2, 1., l)*smoothstep(1.6, 1., l) + vec3(.3, .2, .1)*smoothstep(1.2, 1.8, l));
    if(lmLight.x > 0.){
        vec3 k = vec3(1.3)*lamp(.12, abs(s.x - .38))*smoothstep(.7, .5, abs(s.y));
        k += vec3(1.)*lamp(.09, abs(s.y + .45))*smoothstep(.8, .6, abs(s.x));
        k += vec3(1.1)*lamp(.06, abs(l - .8));
        vec2 b = abs(s - vec2(-.3, .25)) - vec2(.15, .09);
        k += vec3(1.4)*smoothstep(.1, -.02, max(b.x, b.y));
        c += k*lmLight.x;
    }
    // tall bars of light round the horizon: long still streaks in a mirror, torn to ribbons in a sea
    if(lmOut.z > 0.){
        float az = atan(r.x, r.y + 1e-7)/TAU*31. + .5, id = mod(floor(az), 31.), f = fract(az) - .5;
        float k = h21(vec2(id, 2.7)), e = r.z;
        float w = .018 + .05*k*k, on = step(.38, k);
        float x = abs(f + .4*(k - .5)), ends = smoothstep(.0, .02, e)*smoothstep(.22 + .5*k, .18 + .44*k, e);
        vec3 tint = mix(mix(disp(aphexColB), disp(aphexColA), step(.62, k)), vec3(1), .25);
        float soft = .03 + min(gBlur*4.9, .3), bar = smoothstep(w + soft, w, x)*(w + .015)/(w + .5*soft);
        bar = mix(bar, .09, smoothstep(.06, .25, gBlur)); // so tight a curve sees them all at once
        c += lmOut.z*gBars*on*ends*tint*(bar*(1.6 + 2.2*lmPulse*fract(k*7.7)) + .10*exp(-x*9.));
    }
    // the breakdown's: two wide soft sheets of light in the palette's colours, that drift through each other
    if(lmLight.z > 0.){
        float u = s1.x*1.1 + .35*sin(s1.y*2.1 + iTime*.23), v = s1.y*.9 - .3*sin(s1.x*1.7 - iTime*.17);
        vec3 o = disp(aphexColB)*exp(-(u - .35)*(u - .35)*6.9) + disp(aphexColA)*.8*exp(-(v - .45)*(v - .45)*11.) + disp(aphexColC)*.9*exp(-(u + .5)*(u + .5)*4.9);
        c += lmLight.z*o;
    }
    // the breakdown's dawn: a band along the horizon before us, that rises as it grows
    if(lmDawn > 0.){
        float e = max(r.z, 0.), front = .55 + .45*r.y/max(length(r.xy), 1e-4);
        vec3 glow = disp(aphexColA)*1.1*exp(-e/(.02 + .07*lmDawn)) + disp(aphexColB)*.8*exp(-e/(.05 + .30*lmDawn));
        // its clouds: dark against the glow, lit at their edges; they drift, and stand above the haze on the horizon
        float up = asin(min(e, 1.))*DAWN_FINE;
        float k = (skyAt(lmDawnSky, vec2((atan(r.x, r.y + 1e-7) + .10)*DAWN_FINE + iTime*.0025, up + .015), vec2(2.618, .5585), DAWN_FINE) - .5)*3.2;
        k *= smoothstep(.62, .40, up);
        c += lmDawn*front*(glow*exp(2.3*min(k, 0.)) + (glow*.9 + mix(disp(aphexColA), vec3(1), .35)*.26)*max(k, 0.)*2.1);
    }
    // the storm's: low clouds lit from inside, and lightning
    if(lmLight.w > 0.){
        float az = atan(r.x, r.y + 1e-7), da = az - lmBolt.x;
        float lit = lmBolt.y*exp(-da*da*2.2);
        float up = asin(clamp(abs(r.z), 0., 1.));
        float k = skyAt(lmStormSky, vec2(az*STORM_FINE + iTime*.012, up*STORM_FINE + .10), vec2(2.443, .698), STORM_FINE);
        // no brighter on the whole than a storm may be: all the metal mirrors it (its even light taken out, row by row)
        float v = (up*STORM_FINE + .10)/.698;
        k = mix(.5 + 1.35*(k - mix(.585, .77, smoothstep(.35, 1., v))), .57, smoothstep(.85, 1.3, v));
        vec3 sky = gSky*mix(disp(aphexColC)*.12, disp(aphexColB)*.42, smoothstep(.4, .85, k))*smoothstep(.3, .8, k);
        c += lmLight.w*sky*(1. + 5.*lit);
        // the bolt itself: a crooked line from the clouds to the horizon
        if(lmBolt.y > .02 && r.z > -.05){
            float e = max(r.z, 0.);
            float x = lmBolt.x + .10*(noise(vec2(e*16., lmBolt.z)) - .5) + .035*(noise(vec2(e*60., lmBolt.z + 9.)) - .5);
            float w = abs(az - x), up = smoothstep(.42, .3, e);
            c += lmLight.w*mix(disp(aphexColA), vec3(1), .6)*lmBolt.y*up*(3.5*exp(-w/.004) + .5*exp(-w/.035));
        }
    }
    return c*(1. + lmLift + lmBolt.w);
}
// the pool's bare floor where the metal is not: black glass, the studio faint in it
vec3 bareFloor(vec3 rd){ return env(reflect(rd, vec3(0, 0, 1)))*.11; }

// ---- the letters ----
float sdLetExact(vec3 l){
    float S = lmLetA.x;
    float wet = lmLetB.z > 0. ? lmLetB.z*S*.016*noise(vec2(l.x/S*34., l.y/S*5. + iTime*1.6))*noise(vec2(l.x/S*11. + 5., l.y/S*2. + iTime*.9)) : 0.;
    return letSolid(sdLogoExact(sag(l.xy)/S)*S, l.z) - wet;
}
vec3 letNormal(vec3 l){
    vec2 k = vec2(1, -1)*.003*lmLetA.x;
    return normalize(k.xyy*sdLetExact(l + k.xyy) + k.yyx*sdLetExact(l + k.yyx) + k.yxy*sdLetExact(l + k.yxy) + k.xxx*sdLetExact(l + k.xxx) + vec3(0, 0, 1e-7));
}
// a ray (in the letters' frame) against their box, then a short march; the distance along it or -1
float hitLet(vec3 ro, vec3 rd, float tEnd){
    float S = lmLetA.x;
    vec3 bmin = vec3(-S - .02, -S*(.25 + .2*lmLetA.w) - .02, lmLetB.x - .02*S), bmax = vec3(S + .02, S*.25 + .02, lmLetB.y + .02*S);
    vec3 ir = 1./mix(rd, vec3(1e-6), lessThan(abs(rd), vec3(1e-6))); // no 0 x inf at the box's planes
    vec3 t0 = (bmin - ro)*ir, t1 = (bmax - ro)*ir;
    vec3 tn = min(t0, t1), tf = max(t0, t1);
    float a = max(max(tn.x, tn.y), max(tn.z, 0.)), b = min(min(tf.x, tf.y), min(tf.z, tEnd));
    if(a > b) return -1.;
    float t = a;
    for(int i = 0; i < 48; i++){
        float d = sdLet(ro + rd*t);
        if(d < .0003 + t*.0004) return t;
        t += d;
        if(t > b) break;
    }
    return -1.;
}

// ---- metal that stands up out of the pool ----
// the drop's crown: a thin wall that leans out, drawn up into fingers with a bead on each; lower where the camera
// looks in over it
float crown(vec3 p){
    float R = lmCrown.x, H = lmCrown.y, r = length(p.xy);
    // far from the wall a plain distance will do
    float off = max(max(r - R - lmCrown.z*2.2*H - .09, R - .07 - r), p.z - H*1.42);
    if(off > .06) return off;
    const float N = 34.;
    float th = atan(p.y, p.x), a = th/TAU*N, id = floor(a), f = fract(a) - .5;
    float rnd = h21(vec2(mod(id, N), 7.3)), front = .5 - .5*sin(th - lmCam.y);
    float low = H*(1. - .84*front*front);
    float top = low*(.70 + .10*sin(th*5. + 1.3) + .07*sin(th*11. + .4)), tip = low*(.80 + .52*rnd);
    float z = max(p.z, 0.), rc = R + lmCrown.z*z*z/max(H, .05);
    r += .0032*sin(th*27. + z*9.)*smoothstep(0., .1, z); // the wall runs in folds
    float thick = lmCrown.w*(1. - .55*min(z/top, 1.));
    vec2 w = vec2(abs(r - rc) - thick, p.z - top);
    float wall = min(max(w.x, w.y), 0.) + length(max(w, 0.)) - .003;
    float wide = TAU*r/N, side = f*wide, s = clamp((z - top*.7)/max(tip - top*.7, .01), 0., 1.);
    float finger = length(vec3(r - rc, side, p.z - clamp(p.z, 0., tip))) - mix(min(.028, .2*wide), .0065, sqrt(s))*min(H*4., 1.);
    float rt = R + lmCrown.z*tip*tip/max(H, .05);
    float bead = length(vec3(r - rt, side, p.z - tip)) - (.010 + .010*fract(rnd*9.1))*min(H*4., 1.);
    return smin(smin(wall, finger, min(.03, .25*wide)), bead, .012);
}
// What a drop leaves in the air: the column that jumps out of its pit, and the bead it lets go. Each by the drop's age, in
// the drop's own size; both are nothing where standing() starts (.35) and stops (2.85) to draw them, and from 2.75 on.
float columnHigh(float a){ return 4.6*sin(3.1416*clamp((a - .35)/2.5, 0., 1.)); }
float columnWide(float a){ return smoothstep(.35, .7, a)*(1. - smoothstep(2.4, 2.75, a)); }
float beadHigh(float a){ return 4.6*sin(3.1416*min((a - .35)/2.5, .5)) + .9*max(a - 1.6, 0.) - 4.6*max(a - 1.6, 0.)*max(a - 1.6, 0.); }
float beadWide(float a){ return .42*smoothstep(.35, .9, a)*(1. - smoothstep(2.5, 2.75, a)); }
float jet(vec3 p, vec4 f){
    float a = f.z, S = f.w;
    vec2 d = p.xy - f.xy;
    float r = length(d), rad = S*(.20 + .75*exp(-max(p.z, 0.)/(S*.55)))*columnWide(a);
    float col = max(r - rad, p.z - S*columnHigh(a))*.8;
    return smin(col, length(vec3(d, p.z - S*beadHigh(a))) - S*beadWide(a), S*.5*columnWide(a) + 1e-5);
}
// The crown a drop throws up as it hits: a thin wall that runs out with the ring, drawn up into fine points with a bead on
// each, and sinks back before the column stands. By the drop's age, in its own size; nothing of it at 0 and from 1.6 on.
float wallHigh(float a){ return 2.3*pow(max(sin(3.1416*clamp(a/1.6, 0., 1.)), 0.), .8); }
float splash(vec3 p, vec4 f){
    float a = f.z, S = f.w, H = S*wallHigh(a);
    vec2 d = p.xy - f.xy;
    float r = length(d), R = S*(.75 + 1.9*sqrt(a));
    float off = max(max(r - R - 1.3*S, R - .6*S - r), p.z - H*1.55 - .3*S);
    if(off > .8*S) return off; // (past where it blends into the pool, .45/.6 of S: else a step runs round it)
    const float N = 17.;
    float th = atan(d.y, d.x + 1e-7), c = th/TAU*N + f.x*7., id = floor(c), u = fract(c) - .5;
    float top = H*(.62 + .12*sin(th*3. + f.y*20.) + .06*sin(th*7. + f.x*30.));
    float z = max(p.z, 0.), k = z/max(H, .2*S), rc = R + S*.55*k*k;
    r += S*.035*sin(th*31. + k*2.)*k; // the wall runs in folds
    float thick = S*mix(.13, .045, min(z/max(top, .01*S), 1.));
    vec2 w = vec2(abs(r - rc) - thick, p.z - top);
    float wall = min(max(w.x, w.y), 0.) + length(max(w, 0.));
    float wide = TAU*rc/N, finger = 1e3, bead = 1e3;
    for(int j = 0; j < 2; j++){ // this point of it and the nearest one beside it (it may be the higher one: a ray would step through it)
        float to = j == 0 ? 0. : (u < 0. ? -1. : 1.), rnd = h21(vec2(mod(id + to, N), 3.1 + f.x*9.));
        float side = (u - to)*wide, tip = top*(1.18 + .62*rnd), rt = R + S*.55*pow(max(tip, 0.)/max(H, .2*S), 2.);
        float q = clamp((z - top*.75)/max(tip - top*.75, .01*S), 0., 1.);
        finger = min(finger, length(vec3(r - mix(rc, rt, q*q), side, p.z - clamp(p.z, 0., tip))) - S*mix(.15, .05, sqrt(q)));
        bead = min(bead, length(vec3(r - rt, side, p.z - tip)) - S*(.075 + .06*fract(rnd*9.1)));
    }
    float grown = smoothstep(.0, .25, H/S);
    return smin(smin(wall, finger, S*.16), bead, S*.10) + S*.9*(1. - grown); // (nothing of it at either end of its time)
}
// all the small crowns, at p, and how softly they grow out of the pool; big when there is none near
float splashes(vec3 p, out float soft){
    float d = 1e3;
    soft = .01;
    for(int i = 0; i < ${FALLS}; i++){
        if(i >= lmFalls) break;
        vec4 f = lmFall[i];
        if(f.w <= 0. || f.z <= 0. || f.z >= 1.6) continue;
        float e = splash(p, f);
        if(e < d){ d = e; soft = f.w*.45; }
    }
    return d;
}
// all of it but the pool and the small crowns, at p; big when there is none near
float standing(vec3 p){
    float d = 1e3;
    if(lmCrown.y > .004) d = crown(p);
    for(int i = 0; i < ${FALLS}; i++){
        if(i >= lmFalls) break;
        vec4 f = lmFall[i];
        if(f.w <= 0. || f.z <= .35 || f.z >= 2.85) continue;
        float e = length(p.xy - f.xy) - 1.3*f.w; // far off, the distance to the room it stands in will do
        d = e > max(3.*f.w, .07) ? min(d, e) : smin(d, jet(p, f), .02); // (past where it blends into the pool: else a line runs round it)
    }
    return d;
}
float heightAt(vec2 q){ return texture(iChannel1, bakeUV(q)).x; }
float liquid(vec3 p){
    vec4 b = texture(iChannel1, bakeUV(p.xy));
    float d = (p.z - b.x)*b.y, s = 1e3, c = 1e3, soft = .01;
    if(lmCrown.y > .004) s = crown(p);
    for(int i = 0; i < ${FALLS}; i++){
        if(i >= lmFalls) break;
        vec4 f = lmFall[i];
        if(f.w <= 0. || f.z <= 0. || f.z >= 2.85) continue;
        if(f.z > .35){ float e = length(p.xy - f.xy) - 1.3*f.w; s = e > max(3.*f.w, .07) ? min(s, e) : smin(s, jet(p, f), .02); } // (as standing)
        if(f.z < 1.6){ float w = splash(p, f); if(w < c){ c = w; soft = f.w*.45; } }
    }
    return smin(smin(d, s*.7, .045), c*.6, soft);
}
// a ray against the metal: the distance along it, or -1
float hitLiquid(vec3 ro, vec3 rd, float tEnd){
    float t = 0., top = lmBake.w;
    if(ro.z > top){ if(rd.z >= 0.) return -1.; t = (ro.z - top)/-rd.z; }
    for(int i = 0; i < 80; i++){
        if(t > tEnd) break;
        vec3 p = ro + rd*t;
        if(p.z > top && rd.z >= 0.) return -1.;
        float d = liquid(p);
        if(d < .00035*t) return t;
        t += max(d, .0006*t);
    }
    return rd.z < -1e-4 ? max(t, min(ro.z/-rd.z, 400.)) : -1.; // the far pool is flat, out to the horizon
}

// ---- drops in the air: the falling ones and the great one, mirrors with a wobble ----
// a ray against a drop that is k times as tall as wide; distance or -1, n its normal
float hitDrop(vec3 ro, vec3 rd, vec3 c, float r, float k, out vec3 n){
    vec3 o = ro - c, e = rd;
    o.z /= k; e.z /= k;
    float A = dot(e, e), B = dot(o, e), C = dot(o, o) - r*r, h = B*B - A*C;
    n = vec3(0, 0, 1);
    if(h < 0.) return -1.;
    float t = (-B - sqrt(h))/A;
    if(t < 0.) return -1.;
    n = o + e*t; n.z /= k; n = normalize(n);
    return t;
}
// a drop's look: the studio and the pool below it, both bent round its whole face
vec3 dropCol(vec3 pos, vec3 rd, vec3 n, float seed){
    vec3 r = reflect(rd, n);
    float fr = pow(clamp(1. - dot(n, -rd), 0., 1.), 4.);
    vec3 c = r.z < 0. ? env(vec3(r.xy, -r.z))*film(seed + r.x*.7)*.55 : env(r);
    return c*mix(film(seed + dot(n, -rd)*.6), vec3(1), .25 + .75*fr) + disp(aphexColA)*(.05 + .55*fr);
}
// a falling drop's width as it goes under, by its age
float dropWide(float a){ return 1. - smoothstep(.02, .25, a); }
// the nearest falling or great drop before tBest
bool airDrops(vec3 ro, vec3 rd, inout float tBest, out vec3 col){
    bool hit = false;
    col = vec3(0);
    vec3 n;
    if(lmGiant.w > 0.){
        float b = aphexTime*5.;
        float t = hitDrop(ro, rd, lmGiant.xyz, lmGiant.w*(1. - .03*sin(b)), 1.06 + .07*sin(b), n);
        if(t > 0. && t < tBest){
            tBest = t; hit = true;
            vec3 p = ro + rd*t;
            // slow waves run round its skin
            n = normalize(n + .10*sin(n.yzx*5. + iTime*vec3(1.7, 2.3, 1.1) + p*9.) + .05*sin(n.zxy*11. - iTime*vec3(2.1, 1.3, 2.9)));
            col = dropCol(p, rd, n, .2);
        }
    }
    for(int i = 0; i < 2; i++){
        vec4 f = lmFall[i];
        if(f.w <= 0. || f.z >= .25) continue;
        // it falls a fixed way a beat (slow motion), and its skin rings long and flat as it does
        float z = f.w*.6 - f.z*.28, k = 1. + .16*sin(f.z*7.);
        float t = hitDrop(ro, rd, vec3(f.xy, z), f.w*dropWide(f.z)/sqrt(k), k, n);
        if(t > 0. && t < tBest){ tBest = t; hit = true; col = dropCol(ro + rd*t, rd, n, .4 + f.x); }
    }
    return hit;
}

// the letters' own key light: hung where the camera sees it in their faces (set in mainImage)
vec3 gKey = vec3(0, 0, 1);
// the camera: where it is, what is right, up and ahead on the screen (set in mainImage)
vec3 gRo = vec3(0), gRt = vec3(1, 0, 0), gUp = vec3(0, 1, 0), gFw = vec3(0, 0, -1);

// the metal's colour: the studio's light c by the oil film's colour th, whiter at a grazing look
vec3 metal(vec3 rd, vec3 n, float th, vec3 c){
    float fr = pow(clamp(1. - dot(n, -rd), 0., 1.), 5.); // clamped: 1 - dot can dip under 0
    vec3 tint = film(th);
    return c*mix(mix(tint*tint, tint, smoothstep(.2, 1., c.g)), vec3(1), fr*.6);
}
// the pool as something far off sees it: its colour only, no ripples (the letters' and the drops' mirror of it)
vec3 poolFar(vec3 pos, vec3 r){
    vec2 q = pos.xy + r.xy*(max(pos.z, 0.)/max(-r.z, .05));
    vec4 b = texture(iChannel1, bakeUV(q));
    vec2 e = vec2(.012, 0);
    vec2 g = vec2(texture(iChannel1, bakeUV(q + e)).x - b.x, texture(iChannel1, bakeUV(q + e.yx)).x - b.x)/e.x;
    vec3 n = normalize(vec3(-g*lmTune.x, 1));
    vec3 c = metal(r, n, b.z*3. + iTime*.05, env(reflect(r, n)));
    if(lmFront.x < 2.) c = mix(bareFloor(r), c, pourWet(q, b.z));
    return c;
}

// ---- the horses: the pool's own metal, still running down them ----
vec3 steed(vec3 pos, vec3 rd, vec3 n, float deep){
    float open = length(n); // how much light its folds let in
    n /= max(open, 1e-4);
    // metal still runs down them, in long soft folds
    vec3 w = vec3(pos.xy*13., pos.z*5. + iTime*1.7);
    n = normalize(n + .10*(vec3(noise(w.xz + w.y), noise(w.yz + 9. - w.x), .5) - .5));
    if(dot(n, rd) > -.02) n = normalize(n - rd*(dot(n, rd) + .02));
    vec3 r = reflect(rd, n);
    vec3 c = r.z < 0. && deep > 0. ? poolFar(pos, r) : env(vec3(r.xy, abs(r.z)));
    float edge = clamp(1. - dot(n, -rd), 0., 1.), th = pos.z*.9 + edge*.35 + iTime*.05;
    // polished chrome under an open sky: bright where it looks up, a hard line of light at the horizon, dark below it
    vec3 pale = mix(film(th), vec3(1), .45);
    vec3 sky = pale*(.62*smoothstep(.10, .95, r.z) + .50*smoothstep(-.02 - gBlur, .05 + gBlur, r.z)*exp(-max(r.z - .05, 0.)*7.));
    vec3 col = (metal(rd, n, th, c) + sky*2.7)*(.20 + .80*open*open);
    // the light behind them runs along their edges, and lightning flares in it
    col += disp(mix(aphexColB, aphexColA, .35 + .65*n.z*n.z))*(.05 + .85*pow(edge, 2.6))*open*(1. + 1.6*lmBolt.y + .5*aphexBeat*aphexInt);
    return col;
}
// where a ray from the metal meets a horse: a walk along it over the picture of them, by how far off things are
vec3 herdIn(vec3 pos, vec3 r, vec3 c){
    vec2 R = iResolution.xy;
    float t = .03;
    for(int i = 0; i < 11; i++){
        vec3 v = pos + r*t - gRo;
        float z = dot(v, gFw);
        if(z < .05) break;
        vec2 u = vec2(dot(v, gRt), dot(v, gUp))/(z*.6);
        ivec2 at = ivec2(u*R.y + .5*R);
        if(any(lessThan(at, ivec2(0))) || any(greaterThanEqual(at, ivec2(R)))) break;
        vec4 h = texelFetch(lmHerd, at, 0);
        float past = length(v) - h.a;
        if(h.a > 0. && past > 0. && past < .20){ vec3 p = gRo + normalize(v)*h.a; return steed(p, r, h.xyz, 0.)*.75; }
        t = t*1.36 + .016;
    }
    return c;
}

// chrome letters: the studio, the light that sweeps across them each bar, the metal they stand in
// l: the spot in their own frame, nl: its normal there; pos, rd: the spot and the ray in the pool's
vec3 chrome(vec3 l, vec3 nl, vec3 pos, vec3 rd, bool deep){
    vec3 n = fromLet(nl), r = reflect(rd, n);
    vec3 c = r.z < 0. && deep ? poolFar(pos, r) : env(vec3(r.xy, abs(r.z)));
    float fr = pow(clamp(1. - dot(n, -rd), 0., 1.), 5.);
    float face = smoothstep(.6, .95, nl.z);
    vec2 lp = l.xy/lmLetA.x;
    // brushed metal in the palette's light colours, darker toward the letters' feet
    vec3 alb = disp(mix(aphexColC, aphexColA, clamp(.6 + 2.4*lp.y, 0., 1.)));
    float brush = mix(.65 + .35*noise(vec2(lp.x*5., lp.y*300.)), .97, sin(lmLetA.y)); // brushed as they lie, polished as they stand
    vec3 col = c*mix(mix(vec3(.6), alb, .5), vec3(1), fr)*mix(1., .7, sin(lmLetA.y));
    // an anodised film over the faces: the palette's colours, shifting with the angle they are seen from
    vec3 an = film(dot(n, -rd)*1.8 + lp.x*.4 + iTime*.03);
    col += mix(alb, an, .6)*brush*.26*face*lmLetB.w;
    // the key light's broad reflection
    float key = pow(max(dot(r, gKey), 0.), 10.);
    col += mix(an, vec3(1), .45)*key*.55*brush*lmLetB.w;
    // the sweep: a soft bar of light gliding over the faces once a bar
    float sx = lp.x - lmSweep*1.3 + lp.y*1.2;
    float sw = exp(-sx*sx/.012)*face;
    col += mix(disp(aphexColA), vec3(1), .5)*sw*(.6 + .6*aphexInt)*lmLetB.w;
    // a line of light runs round each stroke, so the letters stand out of the metal; it breathes with the beat
    float ed = sdLogoExact(sag(l.xy)/lmLetA.x);
    col += mix(disp(aphexColA), vec3(1), .25)*exp(-abs(ed + .012)/.007)*smoothstep(.2, .7, nl.z)*(.35 + .6*aphexBeat)*lmLetB.w*lmLetB.w;
    // standing, their faces see the dark of the hall: a light of their own keeps them bright
    col += mix(alb, vec3(1), .3)*brush*.46*lmLetB.w*lmLetB.w*face*sin(lmLetA.y);
    // the drop: the letters flare and cool
    col += mix(disp(aphexColA), vec3(1), .3)*min(lmBolt.w, 2.)*.25*face;
    return col;
}

vec3 up1(vec3 r){ return r.z < .03 ? normalize(vec3(r.xy, .03 + abs(r.z - .03)*.5)) : r; } // looking down it sees the pool: the studio again
// what the metal at pos mirrors: the studio, or the letters, the drops and the metal that stands before it
vec3 mirrored(vec3 pos, vec3 rd, vec3 n, float th){
    vec3 r = reflect(rd, n);
    float dim = mix(.5, 1., smoothstep(-.3, .05, r.z)); // (the pool's own light is less)
    r = up1(r);
    vec3 c = env(r);
    // metal that stands in the way: dark, with a little of what it mirrors itself
    // (not among the spikes: their valleys are dark by their own depth)
    if(lmSea.y > .004 || lmCrown.y > .004){
        float t = .010, occ = 1.;
        for(int i = 0; i < 14; i++){
            vec3 p = pos + r*t;
            if(p.z > lmBake.w) break;
            float g = p.z - heightAt(p.xy);
            if(lmCrown.y > .004) g = min(g, crown(p)*.8);
            occ = min(occ, .45 + 7.*(g + .0015)/t);
            if(occ < .02) break;
            t += clamp(g*.8, .006, .12);
        }
        occ = clamp(occ, 0., 1.);
        c = mix(env(normalize(vec3(-r.xy, r.z + .6)))*film(th + .3)*.28, c, occ);
    }
    if(lmHerds > 0 && dot(r.xy, gFw.xy) > 0.) c = herdIn(pos, r, c);
    // the crowns and the columns of the drops that fall by themselves, and their beads (a storm's kicks: its waves tear any image of them)
    for(int i = 0; i < 2; i++){
        vec4 f = lmFall[i];
        if(f.w <= 0. || f.z <= 0. || f.z >= 2.85) continue;
        vec2 to = f.xy - pos.xy;
        float a = dot(r.xy, r.xy), mid = dot(to, r.xy)/max(a, 1e-4), by = length(to - r.xy*mid), wide = 4.2*f.w;
        if(mid < 0. || by > wide || pos.z + r.z*(mid - wide) > 6.*f.w) continue;
        float half1 = sqrt(max(wide*wide - by*by, 0.)/max(a, 1e-4)), t = max(mid - half1, .3*f.w), far = mid + half1;
        for(int j = 0; j < 16; j++){
            vec3 p = pos + r*t;
            float d = f.z < 1.6 ? splash(p, f)*.7 : 1e3;
            if(f.z > .35) d = min(d, jet(p, f)*.8);
            if(d < .02*f.w){
                const vec2 k = vec2(1, -1);
                float h = .03*f.w;
                #define LM_AT(o) min(f.z < 1.6 ? splash(p + o, f) : 1e3, f.z > .35 ? jet(p + o, f) : 1e3)
                vec3 m = normalize(k.xyy*LM_AT(k.xyy*h) + k.yyx*LM_AT(k.yyx*h) + k.yxy*LM_AT(k.yxy*h) + k.xxx*LM_AT(k.xxx*h) + vec3(0, 0, 1e-7));
                #undef LM_AT
                c = dropCol(p, r, m, .3 + f.x)*.8;
                break;
            }
            t += max(d, .02*f.w);
            if(t > far) break;
        }
    }
    float tb = 1e3;
    vec3 dc;
    if(airDrops(pos, r, tb, dc)) c = dc;
    vec3 lo = toLet(pos), ld = toLet(pos + r) - lo;
    float tl = hitLet(lo, ld, min(tb, 3.));
    if(tl > 0.){ vec3 l = lo + ld*tl; c = chrome(l, letNormal(l), pos + r*tl, r, false)*mix(1., .45, sin(lmLetA.y)); } // their image is never as strong as they are
    return c*dim;
}

void mainImage(out vec4 O, in vec2 fc){
    vec2 R = iResolution.xy;
    vec2 p = (fc - .5*R)/R.y;
    float px = .6/R.y; // a pixel's angle

    // the camera: straight down at distance 1/.6 is the original's view (the pool under pixel p is p)
    float cp = cos(lmCam.x), spt = sin(lmCam.x), cy = cos(lmCam.y), sy = sin(lmCam.y);
    vec3 fw = vec3(0, spt, -cp), up = vec3(0, cp, spt), rt = vec3(1, 0, 0);
    vec3 ro = vec3(0, -lmCam.z*spt, lmCam.z*cp);
    mat2 yr = mat2(cy, sy, -sy, cy);
    fw.xy = yr*fw.xy; up.xy = yr*up.xy; rt.xy = yr*rt.xy; ro.xy = yr*ro.xy;
    ro += vec3(lmCamB.x, lmCam.w, lmCamB.y);
    float cr = cos(lmCamB.z), sr = sin(lmCamB.z);
    gRo = ro; gRt = rt*cr + up*sr; gUp = up*cr - rt*sr; gFw = fw;
    vec3 rd = normalize((gRt*p.x + gUp*p.y)*.6 + fw);
    gKey = normalize(vec3(fw.x + .22*sin(lmSpin*.7), fw.y + .12*cos(lmSpin*.5), -fw.z));

    vec3 lo = toLet(ro), ldir = toLet(ro + rd) - lo;
    const float FAR = 9.;
    vec4 steedAt = lmHerds > 0 ? texelFetch(lmHerd, ivec2(fc), 0) : vec4(0);
    float tS = steedAt.a > 0. ? steedAt.a : FAR; // a horse, if there is one
    float tP = hitLiquid(ro, rd, tS);
    if(tP >= tS && tS < FAR) tP = -1.;
    float tL = hitLet(lo, ldir, tP > 0. ? tP : tS);
    // the haze the far pool runs out into: the studio's own light along the horizon
    vec3 hz = env(normalize(vec3(rd.xy, .03)))*.4*film(.12) + disp(aphexColC)*.05;
    float tHit = FAR;
    vec3 col, pos = vec3(0), n = vec3(0, 0, 1);
    vec2 q = vec2(0), g = vec2(0);
    float ld = 1., h0 = 0., sp = 0., h = 0., crowned = 0.; // crowned: 1 on the crown and the jets
    vec3 l = vec3(0), nl = vec3(0, 0, 1); // on the letters: the spot and its normal, in their own frame
    if(tL > 0.){
        // settle the hit onto the smooth surface, so the bevels do not step with the field's texels
        for(int j = 0; j < 3; j++) tL += sdLetExact(lo + ldir*tL);
        l = lo + ldir*tL; pos = ro + rd*tL;
        nl = letNormal(l); n = fromLet(nl);
    } else if(tP > 0.){
        pos = ro + rd*tP;
        q = pos.xy;
        float x0, x1, x2, x3;
        // among the spikes the baked height is coarser than they are: a second round, from where the exact surface is
        bool fine = lmSea.z > .004 && texture(iChannel1, bakeUV(q)).y < lmBake.z*.9;
        for(int j = 0; j < 2; j++){
            float e = clamp(tP*px/max(sqrt(-min(rd.z, -.02)), .2), .0007, .03); // about a pixel, where this ray meets the pool
            h = poolH(q, ld, h0, sp, x3);
            g = vec2(poolH(q + vec2(e, 0), x0, x1, x2, x3) - h, poolH(q + vec2(0, e), x0, x1, x2, x3) - h)/e;
            if(!fine || j == 1) break;
            float f1 = dot(g, rd.xy) - rd.z; // how fast the ray sinks into the metal
            tP += clamp((pos.z - h)/max(f1, .2), -.02, .02);
            pos = ro + rd*tP; q = pos.xy;
        }
        n = normalize(vec3(-g*lmTune.x, 1));
        float soft = .01, thin = 1e3;
        if(lmFalls > 0) thin = splashes(pos, soft)*.6;
        if(lmCrown.y > .004 || lmFalls > 0){
            float a = (pos.z - h)*lmBake.z, b = standing(pos)*.7;
            if(b < .2){
                const vec2 k = vec2(1, -1)*.0012;
                vec3 nb = normalize(k.xyy*standing(pos + k.xyy) + k.yyx*standing(pos + k.yyx) + k.yxy*standing(pos + k.yxy) + k.xxx*standing(pos + k.xxx) + vec3(0, 0, 1e-7));
                crowned = clamp(.5 + .5*(a - b)/.045, 0., 1.);
                n = normalize(mix(n, nb, crowned));
            }
        }
        if(thin < soft){ // on a small crown: its walls are finer than the baked height knows
            float a = (pos.z - h)*lmBake.z, on = clamp(.5 + .5*(a - thin)/soft, 0., 1.), so;
            vec2 k = vec2(1, -1)*max(soft*.05, px*tP);
            vec3 nb = normalize(k.xyy*splashes(pos + k.xyy, so) + k.yyx*splashes(pos + k.yyx, so) + k.yxy*splashes(pos + k.yxy, so) + k.xxx*splashes(pos + k.xxx, so) + vec3(0, 0, 1e-7));
            n = normalize(mix(n, nb, on));
            crowned = max(crowned, on);
        }
        if(dot(n, rd) > -.02) n = normalize(n - rd*(dot(n, rd) + .02)); // a slope the light sees steeper than it is
    }
    if(tL <= 0. && tP <= 0. && tS < FAR) n = normalize(steedAt.xyz + vec3(0, 0, 1e-6));
    // how far the mirror turns from this pixel to the next (nothing across an edge)
    vec3 nx = dFdx(n), ny = dFdy(n);
    float turn = max(dot(nx, nx), dot(ny, ny));
    gBlur = turn > 1.2 ? 0. : 2.*sqrt(turn);
    if(tL > 0.){
        col = chrome(l, nl, pos, rd, true);
        // where the letters meet the metal, a line of light
        float over = pos.z - heightAt(pos.xy);
        col += disp(aphexColA)*exp(-max(over, 0.)/(.02*lmLetA.x))*(.25 + .6*aphexBeat)*lmLetB.w;
        tHit = tL;
    } else if(tS < FAR && tP <= 0.){
        pos = ro + rd*tS;
        // where it breaks through, the metal climbs it: its surface runs over into the pool's
        float over = pos.z - heightAt(pos.xy), k = smoothstep(.05, .0, over);
        vec2 e = vec2(.012, 0);
        vec2 gs = vec2(heightAt(pos.xy + e) - heightAt(pos.xy - e), heightAt(pos.xy + e.yx) - heightAt(pos.xy - e.yx))/(2.*e.x);
        vec3 m = normalize(mix(steedAt.xyz/length(steedAt.xyz), normalize(vec3(-gs*lmTune.x, 1)), k*.6));
        gBlur = clamp(gBlur, .02, .6);
        col = steed(pos, rd, m*mix(length(steedAt.xyz), 1., k), 1.);
        float fog = (1. - exp(-max(tS - 1.7, 0.)*.5))*lmTune.z;
        col = mix(col, hz, fog);
        tHit = tS;
    } else if(tP > 0.){
        float wet = lmFront.x < 2. ? pourWet(q, h0) : 1.;
        float th = h0*3.*smoothstep(0., .025, lmSea.x + lmSea.y) + min(dot(g, g), 2.)*.5*(1. - crowned) + iTime*.05 + pos.z*1.4*crowned;
        // the oil: slow colours that slide over the metal
        if(lmLight.z > 0.) th += lmLight.z*1.1*noise(q*3.1 + vec2(iTime*.11, -iTime*.07));
        col = metal(rd, n, th, mirrored(pos + n*.002, rd, n, th));
        if(crowned > 0. && lmCrown.y > .004) col += crowned*disp(mix(aphexColB, aphexColA, smoothstep(.3, 1., pos.z/lmCrown.y)))*(.10 + .55*pow(clamp(1. - dot(n, -rd), 0., 1.), 2.) + .35*smoothstep(.45, 1.05, pos.z/lmCrown.y));
        // brushed streak along the swell
        float an = pow(abs(dot(g/max(length(g), 1e-5), normalize(vec2(1, .4)))), 24.);
        col += film(th)*an*min(length(g), 1.)*.3*lmLight.x*(1. - crowned);
        col *= 1. + aphexBass*aphexInt*.4;
        // the valleys between the spikes are dark, their tips catch the light
        if(lmSea.z > .002){
            float k = smoothstep(.0, .03, lmSea.z)*(1. - crowned);
            col *= mix(1., .22 + 1.1*smoothstep(0., .55, sp), k*smoothstep(.02, .2, sp + .1));
            col += disp(mix(aphexColB, aphexColA, .5))*pow(clamp(sp, 0., 1.4), 4.)*k*(.10 + .6*lmTune.w);
            if(lmGiant.w > .004){
                float g0 = smoothstep(0., .1, lmGiant.w), R1 = length(q);
                vec3 L = lmGiant.xyz - pos;
                float d2 = dot(L, L);
                col += mix(disp(aphexColB), disp(aphexColA), exp(-d2*6.))*max(dot(n, L/sqrt(d2 + 1e-6)), 0.)*g0*(.6 + .5*aphexBeat)/(.07 + 1.7*d2)*.95*(.25 + .75*smoothstep(0., .7, sp));
                float x = (R1 - 1.9*(1. - lmOut.w))/.10;
                col += disp(aphexColB)*exp(-x*x)*smoothstep(.1, .8, sp)*g0*1.5*smoothstep(0., .25, R1);
            }
        }
        // the crown shades the pool inside it
        if(lmCrown.y > .004) col *= 1. - .6*smoothstep(0., .2, lmCrown.y)*smoothstep(1.02, .8, length(q)/lmCrown.x)*(1. - crowned);
        // a wave's thin crest lets the light through
        if(lmSea.y > .004) col += disp(aphexColB)*smoothstep(.45, 1.5, h/lmSea.y)*.16*lmLight.w;
        // where the metal is not, the pool's bare floor
        if(lmFront.x < 2.) col = mix(bareFloor(rd), col, wet);
        // the letters hide the studio from the metal beside them
        float S = lmLetA.x;
        col *= mix(1. - .7*min(lmLetB.w, 1.), 1., smoothstep(0., .10*S, ld)); // (as they go under they let go of it)
        // light leaks from under the letters
        col += disp(aphexColA)*exp(-max(ld, 0.)/(.014*S))*(.18 + .5*aphexBeat)*lmLetB.w*wet;
        col += disp(aphexColB)*exp(-max(ld, 0.)/(.1*S))*.05*(.5 + aphexBeat)*lmLetB.w*wet;
        // the letters' outline, all that is left of them: light on the water, bent by its ripples
        if(lmOut.y > 0.){
            // (as it comes and goes it is beads of light, that the metal's stream carries off)
            float o = abs(outline(q + n.xy*.05 + .07*(1. - lmOut.y)*(vec2(noise(q*6. + lmFlow*.2), noise(q*6. + 9. - lmFlow*.2)) - .5)));
            float bits = smoothstep(0., .22, 1.22*lmOut.y - noise(q*30.));
            col += bits*wet*(mix(disp(aphexColA), vec3(1), .2)*exp(-o*o/.000009)*(1.5 + 2.2*aphexBeat) + disp(aphexColB)*exp(-o/.02)*(.22 + .5*aphexBeat));
        }
        float fog = (1. - exp(-max(tP - 1.7, 0.)*.5))*lmTune.z;
        col = mix(col, hz, fog);
        tHit = tP;
    } else {
        // past the pool: the studio itself, sunk in haze
        float low = .09 + .55*exp(-rd.z*10.), day = min(lmDawn*1.4, 1.);
        low = mix(low, 1., .8*day); // the dawn is as bright as the metal shows it, and takes the light bars' place
        gBars = .8/low*mix(1., .3, day); gSky = 1.9;
        col = mix(env(rd)*low, hz, .35*lmTune.z*smoothstep(.2, 0., rd.z));
    }

    // behind the standing letters it is darker, whatever is there, so they stand out of it
    if(tL <= 0. && lmShade > 0. && abs(ldir.z) > 1e-4){
        float t = -lo.z/ldir.z;
        if(t > 0. && t < tHit){
            vec2 c = (lo + ldir*t).xy/lmLetA.x;
            float high = tHit == tS && tS < FAR ? .30 : .46; // (a horse that stands over the word keeps its light)
            col *= 1. - lmShade*smoothstep(1.3, .95, abs(c.x))*smoothstep(high, .18, abs(c.y));
        }
    }

    // what is in the air
    vec3 dc;
    gBars = 1.; gSky = 1.; gBlur = .03;
    if(airDrops(ro, rd, tHit, dc)) col = dc;
    for(int i = 0; i < ${BEADS}; i++){
        if(i >= lmBeads) break;
        vec4 b = lmBead[i];
        vec3 oc = ro - b.xyz;
        float B = dot(oc, rd), hh = B*B - dot(oc, oc) + b.w*b.w;
        if(hh > 0.){
            float t = -B - sqrt(hh);
            if(t > 0. && t < tHit){ tHit = t; gBlur = min(2.*px*t/b.w, 1.); vec3 ps = ro + rd*t; col = dropCol(ps, rd, normalize(ps - b.xyz), b.x*.8 + b.y*.6 + b.z); }
        }
    }

    // dust in the studio's air, three layers between the camera and the metal
    for(int i = 0; i < 3; i++){
        float fi = float(i);
        float z = .25 + fi*.42;
        float tz = (z - ro.z)/(abs(rd.z) < 1e-3 ? 1e-3 : rd.z);
        if(tz <= .15 || tz >= tHit || tz > 4.) continue;
        vec2 dpos = (ro.xy + rd.xy*tz)*(7. - fi*1.6) + vec2(iTime*(.05 + fi*.03), -iTime*.04);
        vec2 id = floor(dpos), f = fract(dpos) - .5;
        float hsh = h21(id + fi*17.);
        vec2 o = vec2(h21(id + 3.1 + fi), h21(id + 7.7 + fi)) - .5;
        float sz = .03 + .07*fi;               // the near layer is out of focus: big and soft
        float d = length(f - o*.6);
        float tw = .5 + .5*sin(iTime*3. + hsh*40.);
        float a = (1. - smoothstep(sz*.2, sz, d))*step(.72, hsh)*(.35 + .65*tw)*(.25 + .75*aphexHigh)/(1. + fi*1.5);
        col += mix(disp(aphexColA), vec3(1), .4)*a*.5*lmTune.y;
    }
    O = vec4(clamp(col, 0., 24.), max(tHit, .01));
}
`;

// ---- Image: the lens. Depth of field, smooth edges, the tone ----
const IMAGE = String.raw`
vec3 tone(vec3 c){ return 1. - exp(-c*1.3); }
float blurOf(float d){ return clamp(abs(1./d - 1./lmPost.y)*lmPost.x, 0., 1.); }
void mainImage(out vec4 O, in vec2 fc){
    vec2 R = iResolution.xy, uv = fc/R, tx = 1./R;
    vec4 c = texture(iChannel0, uv);
    float maxR = .016*R.y; // the widest blur, in pixels
    float me = blurOf(c.a);
    vec3 col = tone(c.rgb);
    if(lmPost.x > .001){
        // a disc of 40 taps by the golden angle; a tap counts as far as its own blur reaches here
        vec3 sum = c.rgb; float n = 1.;
        float a = h21(fc)*6.2832;
        for(int i = 1; i <= 40; i++){
            float r = sqrt(float(i)/40.);
            a += 2.3999632;
            vec4 s = texture(iChannel0, uv + vec2(cos(a), sin(a))*r*maxR*tx);
            float b = blurOf(s.a);
            if(s.a > c.a) b = min(b, me*2.); // what lies behind does not bleed over a sharp edge
            float w = smoothstep(r - .12, r + .12, b);
            sum += s.rgb*w; n += w;
        }
        col = tone(sum/n);
    }
    // edges: along them, a blend of the neighbours (FXAA's short form)
    vec3 L = vec3(.299, .587, .114);
    float m = dot(tone(c.rgb), L);
    float nw = dot(tone(texture(iChannel0, uv + vec2(-1, -1)*tx).rgb), L), ne = dot(tone(texture(iChannel0, uv + vec2(1, -1)*tx).rgb), L);
    float sw = dot(tone(texture(iChannel0, uv + vec2(-1, 1)*tx).rgb), L), se = dot(tone(texture(iChannel0, uv + vec2(1, 1)*tx).rgb), L);
    float lo = min(m, min(min(nw, ne), min(sw, se))), hi = max(m, max(max(nw, ne), max(sw, se)));
    if(hi - lo > max(.03, hi*.1)){
        vec2 d = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
        float k = 1./(min(abs(d.x), abs(d.y)) + max((nw + ne + sw + se)*.03, .008));
        d = clamp(d*k, -6., 6.)*tx;
        vec3 a = .5*(tone(texture(iChannel0, uv - d/6.).rgb) + tone(texture(iChannel0, uv + d/6.).rgb));
        vec3 b = a*.5 + .25*(tone(texture(iChannel0, uv - d*.5).rgb) + tone(texture(iChannel0, uv + d*.5).rgb));
        float lb = dot(b, L);
        col = mix(lb < lo || lb > hi ? a : b, col, smoothstep(.02, .12, me*step(.001, lmPost.x)));
    }
    col *= .7 + .3*pow(16.*uv.x*uv.y*(1. - uv.x)*(1. - uv.y), .2);
    O = vec4(col, 1);
}
`;

// ---------------------------------------------------------------------------------------------------------------
// The story: what each chapter asks of the picture. A pure function of the story, so any chapter can follow any.

const UP = Math.PI / 2; // the letters stand upright
const SMALL = 0.26;     // the small letters' half width in pool units (1 = the screen's height, seen straight down)
const BIG = 0.5;        // the giant letters'
const TALL = 0.2;       // the letters' half height, of their half width

const REST = {
  // the camera: pitch from straight down, yaw, distance, what it looks at
  pitch: 0.74, yaw: 0, dist: 1.5, lx: 0, ly: 0.04, lz: 0,
  // the metal: the swell, the storm, the spikes and how far out they stand, their lean, the kick in them, 1 = on
  // crests only, how far apart they stand
  swell: 0.06, sea: 0, spikes: 0, reach: 2.6, lean: 0, dance: 0, crests: 0, grid: 0.05,
  // the light the metal sees: the slope's share, lamps, horizon, oil, the dawn, clouds, light bars and the beat in
  // them, the dark
  // behind the standing letters; bloom; the page's
  // colour split (it tears small bright points on black, so the still chapters and the spikes take less)
  steep: 2, lamps: 1, glow: 1, oil: 0, dawn: 0, clouds: 0, bars: 0, pulse: 1, shade: 0, bloom: 0.8, split: 0.3, haze: 1, dust: 1,
  // the letters: half width, stand, the height of their middle, melt, wet, their light, the outline they leave and its half width
  size: SMALL, stand: 0, deep: 0, melt: 0, wet: 0, lit: 1, outline: 0, trace: 0.42,
  // the great drop: its radius and how high it hangs
  giant: 0, high: 0.5,
  // depth of field and the distance in focus
  dof: 0, focus: 1.5,
  // its own entrance and exit: the metal wells up from under the letters' midline, x -wells .. wells (0: from one spot)
  wells: 0.42,
};
export type Pose = typeof REST;
type Key = keyof Pose;
const KEYS = Object.keys(REST) as Key[];

function clamp01(x: number): number { return Math.min(1, Math.max(0, x)); }
function smooth(e0: number, e1: number, x: number): number { const k = clamp01((x - e0) / (e1 - e0)); return k * k * (3 - 2 * k); }

type Shot = Partial<Pose>;
// The groove, one look a phrase: the small letters stand in the shallows; once in four the original's view from above,
// where they lie down
const GROOVE: Shot[] = [
  { pitch: 1.16, yaw: 0.16, dist: 1.02, ly: -0.05, lz: 0.05 },
  { pitch: 0.96, yaw: -0.24, dist: 1.08, ly: -0.03, lz: 0.04 },
  { pitch: 0.24, yaw: 0.1, dist: 1.2, ly: 0, lz: 0, stand: 0, deep: 0, bars: 0 },
  { pitch: 1.31, yaw: -0.3, dist: 0.96, ly: -0.07, lz: 0.075 },
];
// The breakdown: low over the metal, one look every 32 beats
const BREAK: Shot[] = [
  { pitch: 1.42, yaw: 0.22, dist: 0.78, lx: 0, ly: -0.34, lz: 0.06 },
  { pitch: 1.33, yaw: -0.42, dist: 0.66, lx: -0.04, ly: -0.34, lz: 0.05 },
  { pitch: 0.46, yaw: 0.12, dist: 1.0, lx: 0, ly: -0.15, lz: 0, stand: 0, deep: 0 }, // up for a while: the rings from above, and the letters melt away among them
  { pitch: 1.47, yaw: 0.56, dist: 0.95, lx: -0.05, ly: -0.26, lz: 0.08 },
];
// where its drops fall in each look, pool units: some beside the letters, some close before them, so that the crown one throws
// up hides a part of them for a moment; and the one from above falls on them as they melt away
const BREAK_DROPS: number[][][] = [
  [[0.05, -0.2], [0.38, -0.36]],
  [[0.2, -0.36], [-0.12, -0.52]],
  [[0, -0.02], [-0.3, -0.24]],
  [[0.03, -0.22], [-0.04, -0.62]],
];
// After the drop: low before the giant letters, one look a phrase
const PEAK: Shot[] = [
  { pitch: 1.3, yaw: 0, dist: 1.12, lz: 0.1 },
  { pitch: 1.42, yaw: 0.34, dist: 1.1, lx: 0.03, lz: 0.12 },
  { pitch: 0.92, yaw: -0.2, dist: 1.34, lz: 0.05 },
  { pitch: 1.4, yaw: -0.58, dist: 1.08, lx: -0.07, lz: 0.14 },
];
const DROP_AT: Shot = { pitch: 1.14, yaw: -0.12, dist: 1.5, lx: 0, ly: 0, lz: 0.13 }; // where the great drop falls: the build ends here and the drop begins here
const HANG = 0.44;  // how high the great drop hangs
const SEA = 0.082;  // the storm's height
const CLEAR = 0.068; // how far over the still metal the giant letters' feet stand
const FALL = 1.5;  // beats it falls, when the drop's beat is known
const ROGUE = 0.1; // how much higher the great wave of a phrase is
const OVER = 0.3;  // and the one a herd rides in on: it goes over the giant letters and takes them down with it
/** How far that wave has the letters under, by the beats since it set out: they go down as it breaks over them (its crest is
 *  there at 6.6) and come up again, dripping, before the next phrase. */
export function underOf(wave: number): number { return smooth(5.7, 7, wave) * (1 - smooth(12.8, 15.8, wave)); }

function at(list: Shot[], i: number): Shot { return list[((i % list.length) + list.length) % list.length]; }

/** The storm's look in a phrase: a herd rides in on every second one, and the look from above (2), whose picture ends under
 *  their heads, falls on a phrase between. Each look comes once in four phrases, whichever variant the storm begins with. */
export function stormLook(variant: number, herd: boolean): number {
  const second = ((variant % 4) + 4) % 4 > 1;
  return herd ? (second ? 3 : 0) : second ? 2 : 1;
}
/** How far down the great drop is by the beats left to the drop: 0 it hangs (or nobody knows the beat), 1 it hits. */
function fallOf(s: Story): number { return s.chapter === 'build' && s.toDrop !== null ? clamp01(1 - s.toDrop / FALL) : 0; }
/** What a chapter asks of the picture at this moment of the story; `shot` tells one camera look from another. `fallen`:
 *  how far the great drop has already come down in this build (0..1), however often the DJ loops back. `bars`: the music's
 *  bars since the chapter's first bar line, whole on a bar line: whatever happens ON a bar goes by it; the story's own
 *  count (beatsIn, p) only says how far the chapter is. */
export function poseOf(s: Story, variant: number, fallen = 0, bars = s.beatsIn / 4): { pose: Pose; shot: string } {
  const o: Pose = Object.assign({}, REST);
  const b = Math.max(0, s.beatsIn), p = clamp01(s.p);
  const again = s.chapter === 'drop' || s.chapter === 'peak' ? s.drops > 1 : s.drops > 0; // the second time round
  const eight = Math.max(0, bars) / 8, look = Math.floor(eight), inLook = eight - look; // a breakdown's look lasts eight bars
  let shot = s.chapter as string;
  const put = function (x: Shot): void { Object.assign(o, x); };
  switch (s.chapter) {
    case 'intro':
      put({ pitch: 1.36, yaw: 0.1, dist: 1.15, ly: 0, lz: 0.06, swell: 0.006 * smooth(0.6, 1, p), lamps: 0.06, glow: 0.05, bars: 0.2 + 0.14 * p, pulse: 0, haze: 0.25, steep: 1.6,
        deep: -0.2, lit: 0, bloom: 0.6, split: 0.2, dust: 0.5, dof: 0.012, focus: 1.15, wells: 0 });
      break;
    case 'groove':
      // the pool wakes further as the groove goes on: a higher swell, more light
      put({ swell: 0.04 + 0.036 * p, steep: 1.7, lamps: 0.6 + 0.35 * p, glow: 0.38 + 0.24 * p, bars: 0.3 + 0.25 * p, stand: UP, deep: SMALL * TALL + 0.006, lit: 1, shade: 0.4 });
      put(at(GROOVE, variant));
      shot += variant;
      break;
    case 'breakdown':
      // the longer it lasts the lighter it gets: a dawn grows along the horizon, the metal breathes higher, we come nearer
      put({ swell: 0.032 + 0.036 * p, steep: 1.25, lamps: 0.25, glow: 0.07 + 0.09 * p, oil: 0.55 + 0.4 * p, dawn: 0.75 * p, bars: 0.4 - 0.25 * p, stand: UP, size: again ? 0.33 : 0.24, trace: again ? 0.33 : 0.24,
        deep: (again ? 0.33 : 0.24) * TALL + 0.006, lit: 0.9, shade: 0.5, wet: again ? 0.5 : 0, bloom: 0.7, dof: 0.028, haze: 0.8, dust: 0.8 });
      put(at(BREAK, look));
      // each look drifts on, slowly in and round, for as long as it stands
      o.yaw += 0.16 * (inLook - 0.5); o.dist *= (1.08 - 0.16 * inLook) * (1.08 - 0.14 * p);
      o.focus = o.dist;
      if (o.stand === 0) {
        // seen from above they melt into the pool: a line of light is left of them, then nothing but the rings; they come
        // back out of it as we go down again
        const gone = smooth(0.12, 0.34, inLook);
        o.deep = -0.2 * gone; o.melt = 0.8 * gone; o.lit *= 1 - gone; o.outline = smooth(0.18, 0.34, inLook) * (1 - smooth(0.46, 0.66, inLook));
        o.dof *= 1 - 0.8 * gone; // (the metal itself is what one looks at then: sharp)
      }
      if (again) { o.dist *= 1.3; o.focus = o.dist; } // bigger letters want more room
      shot += look;
      break;
    case 'build': {
      // the spikes rise all the way, with a push where every bar of the music begins
      const bar = bars - Math.floor(bars);
      put(DROP_AT);
      put({ pitch: 1.36 - 0.22 * smooth(0.45, 1, p), yaw: DROP_AT.yaw! - 1.5 * Math.pow(1 - p, 1.6), dist: 1.2 + 0.3 * smooth(0, 1, p), lz: 0.17 - 0.04 * smooth(0.6, 1, p),
        swell: 0.03 * (1 - p), steep: 1, spikes: 0.012 + (again ? 0.128 : 0.108) * Math.pow(p, 1.4) * (1 + 0.22 * Math.exp(-bar * 5)), reach: 0.5 + 2.6 * smooth(0, 0.55, p),
        lean: 0.15 + 0.75 * p, dance: 0.5, lamps: 0.85, glow: 0.3, oil: 0.25 * (1 - p), bars: 0.5 + 0.5 * p,
        stand: UP, size: BIG, deep: -0.2, lit: 0, giant: 0.018 + 0.115 * Math.pow(p, 0.9), high: HANG, bloom: 0.75, focus: 1.3 });
      const x = Math.max(fallen, fallOf(s)); // it falls, and the lights hold their breath
      if (x > 0) {
        put({ high: 0.02 + (HANG - 0.02) * (1 - x * x), lamps: 0.85 - 0.6 * x, glow: 0.3 - 0.22 * x, bars: o.bars * (1 - 0.7 * x) });
      }
      break;
    }
    case 'drop': {
      const rise = 1 - Math.pow(1 - clamp01(b / 3), 3); // the letters come up through the metal
      put(DROP_AT);
      put({ pitch: 1.14 + 0.16 * smooth(1, 16, b), yaw: -0.12 + 0.12 * smooth(0, 16, b), dist: 1.5 - 0.38 * smooth(2, 16, b), lz: 0.13 - 0.03 * smooth(4, 16, b),
        swell: 0.02, steep: 1.2, sea: SEA * smooth(5, 16, b), spikes: 0.04 * smooth(9, 16, b), crests: 1, grid: 0.036, lean: 0.3, dance: 1,
        lamps: 0.75, glow: 0.12, clouds: 0.35 + 0.65 * smooth(4, 16, b), bars: 1,
        stand: UP, size: BIG, deep: -0.2 + (0.2 + BIG * TALL + CLEAR) * rise + 0.03 * Math.sin(Math.PI * clamp01(b / 6)), wet: 1 - 0.65 * smooth(6, 16, b), lit: 1, shade: 0.6, bloom: 0.75, focus: 1.3 });
      break;
    }
    case 'peak':
      put(at(PEAK, variant));
      // the storm rises for as long as it lasts, and closes in
      o.dist *= 1.05 - 0.07 * p;
      put({ swell: 0.02, steep: 1.2, sea: (again ? 1.12 : 1) * SEA * (0.9 + 0.22 * p), spikes: 0.04, crests: 1, grid: 0.036, lean: 0.3, dance: 1, lamps: 0.8 + 0.3 * p, glow: 0.14 + 0.12 * p, clouds: 0.75 + 0.55 * p, bars: 0.85 + 0.3 * p,
        stand: UP, size: BIG, deep: BIG * TALL + CLEAR, wet: 0.35, lit: 1, shade: 0.55, bloom: 0.8, split: 0.25, focus: 1.1 });
      shot += variant;
      break;
    case 'outro': {
      // from what stood before it: the giant letters in their storm, or, in a track with no drop, the small ones
      const down = smooth(0, 13, b), stood = s.drops > 0 ? BIG : SMALL, over = stood * TALL + (s.drops > 0 ? CLEAR : 0.006);
      // (and we drift up and away from it for as long as it is held)
      put({ pitch: 0.76 - 0.26 * p, yaw: 0.08, dist: 1.28 + 0.3 * p, ly: 0, sea: s.drops > 0 ? SEA * (1 - smooth(0, 10, b)) : 0, swell: 0.008, steep: 1.6, lamps: 0.3, glow: 0.1, oil: 0.16,
        clouds: s.drops > 0 ? 0.5 * (1 - down) : 0, bars: 0.45, pulse: 0.5, crests: s.drops > 0 ? 1 : 0, grid: 0.036,
        stand: UP * (1 - smooth(5, 15, b)), size: stood, deep: over * (1 - down) - 0.2 * down, melt: smooth(0, 10, b), wet: s.drops > 0 ? 0.6 : 0, lit: 1 - down,
        outline: smooth(5, 14, b), bloom: 0.75, split: 0.2, dust: 0.6 });
      break;
    }
  }
  return { pose: o, shot };
}
/** The music's bar lines since a chapter's first, for a chapter `beatsIn` beats old at this place in the bar: the first is
 *  the line it began on or up to 0.4 bar after; one that began later in its bar takes the next line. The same whether the
 *  scene was there as it began or comes on in the middle of it. */
export function barLinesAt(beatsIn: number, barPhase: number): number { return Math.floor(0.4 + beatsIn / 4 - barPhase); }
/** Beats the picture takes from what it showed to what the new chapter asks for. The drop takes none: it hits. */
const GLIDE: { [c in Chapter]: number } = { intro: 6, groove: 6, breakdown: 14, build: 8, drop: 0, peak: 8, outro: 12 };

// ---- Its own exit and entrance (transitions-interface.md) ----
const MOVES: Moves = {
  exit: { break: { own: 8, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
  arrive: {
    drop: { own: 1, under: 'cut' }, break: { own: 8, under: 'fade' },
    return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' },
  },
};
/** The front's place while no move of mine plays: past everything (the shader skips the pour at 2 and over). */
export const POUR_FULL = 9;
const POUR_LOBE = 0.22; // as the GLSL's: the swell's folds (0 to 0.93) push the front out by up to this, pool units
const POUR_RISE = 0.14; // how much farther off the pool the camera is once the metal has all gone
/** The width of the front's edge, a share of what the camera sees: wider for a shorter move, so no spot of the
 *  pool goes from bare to metal (or back) within a few frames, even at 174 BPM. */
export function pourEdge(beats: number): number { return Math.min(0.5, 0.03 + 0.42 / Math.max(0.5, beats)); }
/**
 * How far out the metal reaches, and its edge's width: [front, edge], as shares of what the camera sees (front 0: no
 * metal left; 1 + edge: all of it). A pure function of the frame's exit and arrive, so a change that runs back pours
 * the metal back; [POUR_FULL, 0] while no own move of mine plays, and at exit 0 and arrive 1. The drain sets off
 * gently and the last of the metal slips away; the pour wells up at once and slows as it reaches the far pool.
 */
export function pourFront(f: Pick<Frame, 'exit' | 'arrive' | 'own' | 'moveBeats'>): [number, number] {
  if (!f.own) return [POUR_FULL, 0];
  const edge = pourEdge(f.moveBeats);
  if (f.exit > 0) {
    const x = Math.min(1, f.exit);
    return [(1 + edge) * (1 - x * x * (3 - 2 * x)), edge];
  }
  if (f.arrive < 1) return [(1 + edge) * (1 - Math.pow(1 - Math.max(0, f.arrive), 1.5)), edge];
  return [POUR_FULL, 0];
}
const SWELL_MAX = 0.93; // as the GLSL's: the swell's highest
/** The metal SURELY at pool spot (x, y) for the front `fr` (lmFront): the shader's pourWet at the swell's highest. */
export function pourSureAt(fr: THREE.Vector4, x: number, y: number): number {
  if (fr.x >= 2) return 1;
  const d = Math.sqrt(Math.pow(Math.max(Math.abs(x) - fr.w, 0), 2) + y * y);
  const k = Math.min(1, Math.max(0, (fr.x - Math.min((d + POUR_LOBE * SWELL_MAX) / fr.z, 1)) / fr.y));
  return k * k * (3 - 2 * k);
}
/**
 * The farthest out from where the metal wells up (the distance to the line x -cap .. cap, the shader's pourOut, pool
 * units) that the camera (lmCam, lmCamB) sees on a screen of this aspect. The distance to a segment is convex, so its
 * most over the pool the screen sees is at one of the four corners' rays (as the shader casts them). A ray that grazes
 * the pool, or looks over it, counts as reaching 4 out (the haze hides the rest).
 */
export function seenReach(cam: THREE.Vector4, camB: THREE.Vector3, aspect: number, cap: number): number {
  const cp = Math.cos(cam.x), sp = Math.sin(cam.x), cy = Math.cos(cam.y), sy = Math.sin(cam.y);
  const ox = sy * cam.z * sp + camB.x, oy = -cy * cam.z * sp + cam.w, oz = cam.z * cp + camB.y;
  const cr = Math.cos(camB.z), sr = Math.sin(camB.z);
  let most = 0;
  for (let i = 0; i < 4; i++) {
    const x0 = (i & 1 ? 0.5 : -0.5) * aspect, y0 = i & 2 ? 0.5 : -0.5;
    const px = (cr * x0 - sr * y0) * 0.6, py = (sr * x0 + cr * y0) * 0.6;
    // rt * px + up * py + fw before the yaw (rt = x, up = (0, cp, sp), fw = (0, sp, -cp)), then the yaw on xy
    const dx = px, dy = cp * py + sp, dz = sp * py - cp;
    const rx = cy * dx - sy * dy, ry = sy * dx + cy * dy;
    let far = 4;
    if (dz < -1e-3) {
      const bx = Math.max(Math.abs(ox + rx * oz / -dz) - cap, 0), qy = oy + ry * oz / -dz;
      far = Math.min(4, Math.sqrt(bx * bx + qy * qy));
    }
    most = Math.max(most, far);
  }
  return most;
}

// ---- What moves by itself: pure functions of the music's place, so a jump lands in the right picture ----

/** 0..1 from two numbers, always the same (the CPU's own; no picture depends on it matching the shader's). */
function rnd(a: number, b: number): number { const x = Math.sin(a * 127.1 + b * 311.7 + 1.3) * 43758.5453; return x - Math.floor(x); }

/** The undersides of the letters' strokes, in SVG units: [x from, x to, y]. Metal drips from them. */
const EDGES: number[][] = [];
LETTERS.forEach(function (letter) {
  letter.forEach(function (poly) {
    const low = Math.max.apply(null, poly.map(function (q) { return q[1]; }));
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      if (a[1] === low && b[1] === low) EDGES.push([Math.min(a[0], b[0]), Math.max(a[0], b[0]), low]);
    }
  });
});

/** The n-th spot in the pool off a box round the letters, anywhere else within x and y (pool units). */
function offLetters(out: { x: number; y: number }, n: number, xr: number, yr: number, bx: number, by: number): void {
  for (let i = 0; i < 16; i++) {
    const x = (rnd(n, 70 + i) * 2 - 1) * xr, y = (rnd(n, 90 + i) * 2 - 1) * yr;
    if (Math.abs(x) >= bx || Math.abs(y) >= by) { out.x = x; out.y = y; return; }
  }
  out.x = (rnd(n, 70) < 0.5 ? -1 : 1) * (bx + rnd(n, 71) * Math.max(0, xr - bx));
  out.y = (rnd(n, 90) * 2 - 1) * yr;
}

const BAR_TURN = 0.35; // radians the lights turn on each bar
const BEAD_G = 1.6;    // a kick's beads fall back at this much a second a second (x2)
/** A splash: where, seconds since its kick, how strong, its size, its number; left: how much of it is still there (1 but
 *  for one that is being taken back for the next kick). */
interface Splash { x: number; y: number; age: number; amp: number; size: number; seed: number; left: number }
/** What is left, dt seconds on, of a splash with KICKS - 1 newer ones: it draws back into the pool, under two fifths of it a
 *  frame, and is gone in 0.12 s (the closest the detector says two kicks), so its place is free for the next one. */
function spent(left: number, dt: number): number { return Math.max(0, (left + 0.054) * Math.exp(-dt / 0.0387) - 0.054); }

export function liquidMetal(): ShadertoyScene & { moves: Moves; story: { drop: 'own' }; load: () => Promise<void>; herd: Herd; hint: LiquidMetalHint } {
  const own = new Stock('liquid-metal'), rain = new Stock('rain-window'); // (the storm's sky is Rain Window's)
  const herd = new Herd(own);
  const v4 = function (): THREE.Vector4 { return new THREE.Vector4(); };
  const list = function (n: number): THREE.Vector4[] { const r: THREE.Vector4[] = []; for (let i = 0; i < n; i++) r.push(v4()); return r; };
  const u = {
    lmSpin: { value: 0 }, lmLift: { value: 0 }, lmSweep: { value: -2 }, lmRainbow: { value: 0 }, lmFlow: { value: 0 },
    lmThump: { value: 0 }, lmPulse: { value: 0 }, lmDawn: { value: 0 }, lmShade: { value: 0 }, lmWave: { value: v4() },
    lmCam: { value: v4() }, lmCamB: { value: new THREE.Vector3() }, lmSea: { value: v4() }, lmSpike: { value: v4() },
    lmLetA: { value: v4() }, lmLetB: { value: v4() }, lmCrown: { value: v4() }, lmRing: { value: v4() }, lmGiant: { value: v4() },
    lmLight: { value: v4() }, lmBolt: { value: v4() }, lmOut: { value: v4() }, lmTune: { value: v4() }, lmPost: { value: new THREE.Vector2() }, lmBake: { value: v4() },
    lmFall: { value: list(FALLS) }, lmFalls: { value: 0 }, lmPush: { value: list(PUSHES) }, lmPushes: { value: 0 }, lmBead: { value: list(BEADS) }, lmBeads: { value: 0 },
    lmFront: { value: new THREE.Vector4(POUR_FULL, 0, 1, 0) },
    lmDawnSky: { value: own.picture('dawn.webp') }, lmStormSky: { value: rain.picture('sky-storm.webp') },
    lmHerd: herd.uniforms.lmHerd, lmHerds: herd.uniforms.lmHerds, lmHump: herd.uniforms.lmHump,
  };
  const eye = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), ahead = new THREE.Vector3(); // the camera, for the horses
  let spinTarget = 0;
  let lastT = Infinity;
  let rise = 0;
  let ringX = 0, ringY = 0, ringAmp = 0, ringWide = 1; // the last kick's push into the ripples
  const drips: number[] = []; // how much of each drop that runs off the letters is there
  let kicks = 0; // since the scene came on: each throws its splash somewhere else
  let vocal = 0;
  let boltAge = 9, boltAz = 0, boltSeed = 0;
  let air = 99, aloft = 0; // the crown's spray: beats since its strike, and how much of it is left (1; less once the chapter was left)
  let high = 1; // how high that crown stood: 1 the drop's, 0.5 its echo's
  let struck = 9, flash = 0; // beats since the drop (or its echo in the storm) struck, and how bright its flash was
  let wasBeads: number[] = []; // the height over the pool each timed bead had on the last frame, by its own number
  const splashes: Splash[] = []; // the last kicks', the newest first
  for (let i = 0; i < KICKS; i++) splashes.push({ x: 0, y: 0, age: 9, amp: 0, size: 0, seed: 0, left: 1 });
  // the picture as shown: a blend from what it showed when the chapter (or its look) changed to what is asked now,
  // so nothing ever leaves the range between the two
  const shown: Pose = Object.assign({}, REST), was: Pose = Object.assign({}, REST);
  let leftBeats = 0, leftOf = 1;
  let barLines = 0, lastBar = 0; // bar lines since the chapter's first, by the music
  let line = -Infinity, tall0 = 0; // the beat (beatPos) the storm's last strike was on, and how high it throws the crown
  let fallen = 0; // how far the great drop has come down in this build
  let lastChapter: Chapter | null = null, lastShot = '', lastIn = 0;
  // the two drops that fall by themselves: where, their own size, age (0 = it hits) and how fast it runs, the music's beat
  // it hits on (beatPos), the bar line of the last landing; free: since when it can take another, in bars; held: it began
  // in the last chapter and is still on its way; brings: the metal comes with it
  const falls = [0, 1].map(function () { return { x: 0, y: 0, size: 0, age: 9, rate: 1, land: -Infinity, hit: -1, free: 0, held: false, brings: false }; });

  // The metal's stream, as drawn: the travel (slows right down in breakdowns) plus a shove on each beat. The
  // shove follows the MUSIC's beat phase (never the scene's own count) and its size is latched when the beat
  // starts. What is drawn moves by the frame's step of the two, and a step back (the shove's ease-out outrunning a
  // slow travel, a falling intensity, the phase reset at a drop) counts as none: never backwards, never held, and
  // every beat moves on by at least its travel.
  const shove = function (fb: number): number { return 1 - Math.pow(1 - fb, 3) - fb; };
  let lastTravel = 0;
  let lastFb = 0;
  let shoveAmp = 0;
  let drawn = 0;
  function flowStep(f: Frame, entered: boolean): void {
    const a = f.audio;
    const fb = Math.min(1, Math.max(0, a.beatPhase));
    if (entered) {
      shoveAmp = Math.min(1, Math.max(0, a.intensity));
      drawn = shoveAmp * shove(fb);
      lastTravel = f.travel;
      lastFb = fb;
    } else if (a.onBeat) {
      // a new beat: latch the shove's size; its phase starts from 0 (on an entry frame the shove is counted above)
      shoveAmp = Math.min(1, Math.max(0, a.intensity));
      lastFb = 0;
    }
    const d = f.travel - lastTravel;
    lastTravel = f.travel;
    const step = (d > 0 && d < 1 ? d : 0) + shoveAmp * (shove(fb) - shove(lastFb));
    lastFb = fb;
    drawn += Math.max(0, step);
    u.lmFlow.value = drawn;
  }

  /** The picture this frame: the chapter's own, reached from the last one's over some beats. */
  function glide(s: Story, variant: number, db: number, fresh: boolean, bars: number, cued: boolean): boolean {
    const back = s.beatsIn < lastIn - 0.01; // the deck went back (a loop, a roll, a cue) inside its chapter
    // once the great drop is on its way it does not go back up with a loop: it hangs where it is, and rises only slowly
    fallen = fresh || s.chapter !== 'build' ? 0 : Math.max(fallOf(s), fallen - db / 32);
    const want = poseOf(s, variant, fallen, bars);
    const turned = fresh || s.chapter !== lastChapter || (s.chapter === 'drop' && back && s.beatsIn < 1);
    if (turned || back || cued || want.shot !== lastShot) { // (a cue forward too: the bars are other ones, and the look goes by them)
      leftOf = fresh ? 0 : turned || want.shot !== lastShot ? GLIDE[s.chapter] : Math.min(cued ? 4 : 1, GLIDE[s.chapter]);
      leftBeats = leftOf;
      KEYS.forEach(function (k) { was[k] = shown[k]; });
      was.yaw = want.pose.yaw + Math.atan2(Math.sin(was.yaw - want.pose.yaw), Math.cos(was.yaw - want.pose.yaw)); // the short way round
    } else leftBeats = Math.max(0, leftBeats - db);
    const x = leftOf > 0 ? leftBeats / leftOf : 0, k1 = x * x * (3 - 2 * x);
    KEYS.forEach(function (k) { shown[k] = want.pose[k] + (was[k] - want.pose[k]) * (k === 'spikes' ? k1 * k1 * k1 : k1); }); // (spikes draw in first)
    lastChapter = s.chapter; lastShot = want.shot; lastIn = s.beatsIn;
    return turned;
  }

  let pushes = 0, beads = 0;
  const spot = { x: 0, y: 0 };
  let stormy = 0, lastVariant = 0; // the storm's look, and the page's variant it was chosen for
  // the great wave: beats since it set out, the phrase it came with, is it to go over the letters, and how much of that height it has
  let waveAge = 0, waveOf = 0, waveBig = false, waveHigh = 0;
  let under = 0, soaked = 0; // how far the letters are under for it, and how wet they are from it
  let rode = -Infinity, reared = -Infinity; // the beats (beatPos) the last herd and the last single horse came on
  function push(x: number, y: number, hard: number, wide: number): void {
    if (pushes < PUSHES && hard > 0) u.lmPush.value[pushes++].set(x, y, hard, wide);
  }
  function bead(x: number, y: number, z: number, r: number): void {
    // each bead is drawn as the metal surely under it now: it shrinks away over the bare floor
    // (and grows out of the still metal and shrinks back into it: a wave's trough lies lower than where it ends)
    const w = r * pourSureAt(u.lmFront.value, x, y) * smooth(0, 1, z / (2.4 * r));
    if (beads < BEADS && w > 0.0004) u.lmBead.value[beads++].set(x, y, z, w);
  }

  const scene = new ShadertoyScene({
    name: 'Liquid Metal',
    kind: 'both',
    bloom: 0.8,
    common: COMMON,
    passes: [
      { id: 'A', glsl: BUF_A, float: 'full', time: 'seconds', channels: { 0: { source: 'A' } } },
      { id: 'B', glsl: BUF_B, float: 'full', time: 'travel', channels: { 0: { source: 'A' } } },
      { id: 'C', glsl: BUF_C, time: 'travel', channels: { 0: { source: 'A' }, 1: { source: 'B' } } },
      { id: 'image', glsl: IMAGE, time: 'travel', channels: { 0: { source: 'C' } } },
    ],
    uniforms: u,
    onFrame: function (f: Frame, kit: ShadertoyScene) {
      const a = f.audio, s = f.story;
      const dt = Math.max(0, Math.min(0.1, f.dt)), db = dt * a.bpm / 60;
      // a returning scene starts as a new one does: everything kept from its last visit goes
      const entered = f.t < lastT || (s.entered && s.from === null);
      lastT = f.t;
      if (entered) {
        spinTarget = 0; rise = 0; kicks = 0; vocal = s.vocal || 0; boltAge = 9; boltAz = 0; boltSeed = 0; struck = 9; flash = 0; air = 99; aloft = 0; ringX = ringY = ringAmp = 0; ringWide = high = 1; wasBeads = [];
        u.lmSpin.value = 0;
        line = -Infinity; tall0 = 0;
        splashes.forEach(function (n) { n.x = n.y = 0; n.age = 9; n.amp = n.size = n.seed = 0; n.left = 1; });
        herd.clear(); rode = reared = -Infinity;
      }
      flowStep(f, entered); // first: the sea, the camera and the clouds move by it
      const int = Math.min(1, Math.max(0, a.intensity));
      // Where in its bars the chapter is, by the music's clock: settled once, as the chapter turns, and then carried on by
      // the bar lines as they pass. (The story counts beats from wherever the chapter began, which can be anywhere in a bar,
      // and that count can slide against the music's.) A chapter that begins late in a bar takes the next line as its first.
      // A hot cue inside the chapter settles it anew: what comes round in a long one goes by the track's own count.
      const next = entered || s.chapter !== lastChapter, cued = !next && Math.abs(s.beatsIn - lastIn - db) > 1;
      if (next || cued) { barLines = barLinesAt(s.beatsIn, a.barPhase); }
      else if (a.barPhase < lastBar - 0.5) barLines++;
      else if (a.barPhase > lastBar + 0.5) barLines--; // the engine moved its phase back over the line
      lastBar = a.barPhase;
      const bars = barLines + a.barPhase;
      const count = a.beatIndex + a.beatPhase; // beats the engine counts its phrases by: from the drop, or a deck's chapter
      // The storm's look: another one on each phrase line; but the camera leaves the look from above five beats before it,
      // so that it is down again when the herd comes.
      const from16 = a.beatIndex - (s.source === 'decks' ? 16 : 0);
      if (next || f.variant !== lastVariant) stormy = stormLook(f.variant, Math.floor((from16 + 2) / 16) % 2 !== 0);
      else if (stormy === 2 && ((from16 % 16) + 16) % 16 >= 11) stormy = stormLook(f.variant + 1, true);
      lastVariant = f.variant;
      const turned = glide(s, s.chapter === 'peak' ? stormy : f.variant, db, entered, bars, cued);
      const o = shown, b = Math.max(0, s.beatsIn), t = f.t;
      pushes = 0; beads = 0;

      // ---- the camera, with a slow drift on top ----
      // its own exit and entrance: it rises off the pool as the metal drains and comes down as it pours back
      // (exactly 1 while no move of mine plays)
      const pf = pourFront(f);
      const met = pf[0] >= POUR_FULL ? 1 : pf[0] / (1 + pf[1]); // how much of the metal is here
      const lift = 1 + POUR_RISE * (1 - met);
      const low = smooth(0.9, 1.3, o.pitch); // near the metal the drift is smaller
      u.lmCam.value.set(
        Math.max(0, o.pitch + (0.05 - 0.035 * low) * Math.sin(t * 0.11)),
        o.yaw + 0.06 * Math.sin(t * 0.07),
        o.dist * (1 + 0.04 * Math.sin(t * 0.09)) * lift,
        o.ly,
      );
      u.lmCamB.value.set(o.lx, o.lz + 0.6 * o.sea * 0.25 * Math.sin(u.lmFlow.value * 0.5), o.sea * 0.5 * Math.sin(u.lmFlow.value * 0.37));
      // its own exit and entrance: how far out the metal reaches, as a share of what the camera sees now (set before
      // anything below decides by it)
      const front = u.lmFront.value.set(pf[0], pf[1], seenReach(u.lmCam.value, u.lmCamB.value, kit.h > 0 ? kit.w / kit.h : 16 / 9, o.wells) + POUR_LOBE * 0.95, o.wells);

      // ---- the drop: the great drop hits on its first beat, and the crown and the great wave run from there ----
      // In the storm it strikes again, smaller, on every second phrase line from the drop. The microphone's count begins there;
      // a deck's begins with the storm, 16 beats on. (So no line of it is where a chapter begins: the page runs a moment past
      // such an edge before it knows whether the deck does, story/decks.ts, SURE_MS.) A strike begins on the frame of its line
      // or not at all, runs whole by the music's beats, whatever a deck does meanwhile, and none begins while one still stands.
      const inDrop = s.chapter === 'drop', big = s.drops > 1 ? 1.15 : 1;
      struck += db;
      const lined = s.chapter === 'peak' && a.onBeat && (((a.beatIndex - (s.source === 'decks' ? 16 : 0)) % 32) + 32) % 32 === 0 && struck >= 7.5;
      if (lined) { line = Math.floor(a.beatPos); tall0 = 0.42 + 0.22 * clamp01(s.p); }
      const echo = s.chapter === 'peak' && a.beatPos - line < 14 ? Math.max(0, a.beatPos - line) : -1;
      const hit = inDrop ? b : echo; // beats since it struck; -1: not now
      const crown = u.lmCrown.value, ring = u.lmRing.value;
      if (entered) { crown.set(0.66, 0, 0.3, 0.01); ring.set(9, 0, 0.1, 0); }
      if (hit >= 0) {
        const k = (inDrop ? 1 : tall0) * big * met, stay = inDrop ? smooth(5, 12.5, hit) : smooth(2, 7.5, hit);
        crown.set(0.2 + 0.46 * (1 - Math.exp(-hit * 1.1)) + 0.012 * hit, 0.36 * k * (1 - Math.exp(-hit * 2.4)) * (1 - stay), 0.22 + 0.03 * hit, 0.02 * (1 - 0.6 * stay));
        ring.set(0.3 + 0.5 * hit, 0.085 * k * Math.exp(-hit * 0.4), 0.09 + 0.03 * hit, 0.05 * k * Math.exp(-hit * 0.7));
      } else { // the chapter was left with the crown still up: it falls where it stands
        const sink = Math.exp(-dt * 6);
        crown.y = crown.y * sink * met < 0.002 ? 0 : crown.y * sink; ring.y = ring.y * sink * met < 0.002 ? 0 : ring.y * sink; ring.w *= sink; ring.x += 0.5 * db;
      }
      // its flash and its push into the ripples: one a strike, and never two within a beat, however short a loop the
      // DJ rolls on the drop
      if (lined || (inDrop && turned && b < 1 && struck >= 1)) { struck = 0; flash = inDrop ? 3.6 : 0.6; push(0, 0, 0.5 * met, 90); }

      // ---- drops that fall by themselves: on a bar line, one at a time, somewhere the camera looks ----
      const quiet = s.chapter === 'intro' || s.chapter === 'breakdown' || s.chapter === 'outro';
      falls.forEach(function (d, i) {
        const slot = u.lmFall.value[i];
        if (entered) { d.x = d.y = d.size = d.free = 0; d.age = 9; d.rate = 1; d.land = -Infinity; d.hit = -1; d.held = d.brings = false; }
        // one that is on its way when a quiet chapter follows another falls, rises and falls back to its end
        if ((next || cued) && !entered) { d.held = quiet && d.size > 0 && d.age < 3; d.hit = -1; }
        if (d.held && d.age >= 3) d.held = false;
        if (next || cued || d.held) d.free = bars; // since when it can take another
        // the intro and the breakdown: every two bars (a second one between them in the breakdown); the outro: every four
        const every = s.chapter === 'outro' ? 4 : 2, off = s.chapter === 'outro' ? 3 : i === 0 ? 1 : 2;
        const n = Math.floor((bars - off + 1) / every), hit = off + n * every, age = (bars - hit) * 4; // the bar line it lands on; beats since
        // one that would already be in sight then is left out
        const on = quiet && !d.held && n >= 0 && (hit - d.free) * 4 >= 2.39 && (i === 0 || (s.chapter === 'breakdown' && hit > 6));
        const was = d.age;
        if (on) {
          const spot = s.chapter === 'breakdown' ? BREAK_DROPS[Math.floor(hit / 8) % BREAK_DROPS.length][i]
            : s.chapter === 'outro' ? [(rnd(n, 1) - 0.5) * 0.9, rnd(n, 5) < 0.5 ? -0.27 : 0.27] : [o.lx, o.ly];
          d.x = spot[0]; d.y = spot[1];
          d.rate = s.chapter === 'breakdown' ? 0.8 : 1.1;
          d.size = (s.chapter === 'breakdown' ? (s.drops > 0 ? 0.034 : 0.027) * (0.75 + 0.6 * clamp01(s.p)) : 0.026) * (i ? 0.7 : 1)
            * smooth(-4, -3, age); // (it gathers high up, over the first beat of its fall)
          d.age = age * d.rate; d.land = a.beatPos - age;
          // coming in after another show, the first drop of the intro falls on the bare floor, and the metal of its own
          // entrance spreads from where it lands
          d.brings = s.chapter === 'intro' && n === 0;
        } else {
          d.age = Math.min(9, (a.beatPos - d.land) * d.rate); // left in the air, it still lands on the music's beat
          if (!d.held) d.size = d.size < 0.002 ? 0 : d.size * Math.exp(-dt * 9); // one left in the air is gone within a moment
        }
        const brings = d.brings && f.own && f.exit === 0 ? 1 - smooth(0, 1, d.age) : 0;
        slot.set(d.x, d.y, d.age, d.size * Math.max(brings, pourSureAt(front, d.x, d.y)));
        // it lands once, however the music's phase is nudged, and its column falls back once
        const lands = on ? hit : 0;
        if (d.age >= 0 && was < 0 && d.size > 0 && d.hit !== lands) { d.hit = lands; push(d.x, d.y, s.chapter === 'breakdown' ? 0.8 : 1.5, 2.6); }
        if (d.age >= 2.8 && was < 2.8 && was > 0 && d.size > 0) push(d.x, d.y, 0.5, 2);
      });

      // ---- the kick: a splash off the letters throws up beads; every kick has its own, however close they come ----
      // Its strength is decided on the kick's frame by the metal surely at its spot then, and kept: a splash that
      // struck the bare floor never throws a bead or pushes a ring, however the metal comes after.
      splashes.forEach(function (n) { n.age += dt; });
      splashes[KICKS - 1].left = spent(splashes[KICKS - 1].left, dt);
      const splashy = s.chapter === 'groove' || s.chapter === 'peak';
      if (a.onKick && splashy) {
        const n = splashes.pop()!;
        splashes.unshift(n);
        n.age = 0; n.left = 1; n.seed = ++kicks;
        offLetters(n, kicks, 0.8, 0.5, o.size * 1.12, o.size * (0.36 - 0.12 * clamp01(o.stand / UP)));
        n.size = (s.chapter === 'peak' ? 0.032 : 0.021) * (0.85 + 0.45 * clamp01(s.p)) * (a.onPhrase ? 1.5 : 1); // a phrase begins with a big one
        n.amp = Math.min(1, 0.3 + int) * pourSureAt(front, n.x, n.y);
      }
      // where the kick pushes the ripples: at its splash; elsewhere one soft ring from the middle of the picture
      if (a.onKick) {
        ringX = splashy ? splashes[0].x : o.lx; ringY = splashy ? splashes[0].y : o.ly;
        ringAmp = (splashy ? 0.22 : 0.05) * (splashy ? splashes[0].amp : Math.min(1, 0.3 + int) * pourSureAt(front, o.lx, o.ly)); ringWide = splashy ? 1.8 : 9;
      }
      // (its strength from the page's kick envelope, in place of the original's 30-150 Hz band of the microphone)
      const kx = clamp01((a.kick - 0.55) / 0.45);
      push(ringX, ringY, ringAmp * kx * kx * (3 - 2 * kx), ringWide);
      splashes.forEach(function (n, i) {
        const slot = u.lmFall.value[2 + i];
        slot.set(n.x, n.y, n.age * 4.2, n.size * n.amp * n.left);
        if (n.size <= 0 || n.amp <= 0 || n.left <= 0) return;
        for (let j = 0; j < 10; j++) {
          const an = rnd(n.seed, j) * 6.2832, v = (0.1 + 0.2 * rnd(n.seed + 0.5, j)) * (n.size / 0.024), vz = (0.45 + 0.35 * rnd(n.seed + 0.7, j)) * n.amp;
          const z = (vz * n.age - BEAD_G * n.age * n.age) * n.size / 0.024, // (a bigger splash is higher, not longer)
            bx = n.x + Math.cos(an) * v * n.age, by = n.y + Math.sin(an) * v * n.age, land = vz / BEAD_G;
          if (z > 0) bead(bx, by, z, n.size * 0.32 * (0.5 + 0.7 * rnd(j, 3)) * n.amp * n.left);
          else if (n.age >= land && n.age - dt < land) push(bx, by, 0.35 * n.amp * n.left, 0.35);
        }
      });

      u.lmFalls.value = u.lmFall.value.reduce(function (n, q, i) { return q.w > 0 && q.z <= 3 ? i + 1 : n; }, 0); // (from 3 on nothing of one is left)

      // ---- the crown's spray, and what drips off the letters: timed by the music ----
      const beadsWere = wasBeads;
      if (hit >= 0) high = inDrop ? 1 : 0.5;
      wasBeads = [];
      // a wave that went over the letters has them under it for some beats. (After a cue they go to where the music says at
      // their own pace: a beat and a half from the one to the other)
      if (entered) under = soaked = 0;
      const down = s.chapter === 'peak' ? waveHigh * underOf(waveAge) : 0;
      under += Math.max(-0.7 * db, Math.min(0.7 * db, down - under));
      soaked = Math.max(under, soaked * Math.exp(-db / 5));
      const deep = o.deep - under * (o.deep + o.size * TALL + 0.1), wet = Math.max(o.wet, soaked);
      const timed = function (id: number, bx: number, by: number, z: number, r: number): void {
        wasBeads[id] = z;
        if (z > 0) bead(bx, by, z, r);
        else if ((beadsWere[id] || 0) > 0) push(bx, by, 0.3 * pourSureAt(front, bx, by), 0.5);
      };
      if (hit >= 0) { air = hit; aloft = 1; } else { air += db; aloft = aloft < 0.01 ? 0 : aloft * Math.exp(-dt * 5); } // left early, it fades
      const many = high > 0.7 ? SPRAY : SPRAY / 2; // the echo's crown is lower and throws half as many, all round it
      if (aloft > 0 && met > 0) for (let i = 0; i < many; i++) {
        // off a finger of the crown, up and out, and slowly back
        const go = 0.7 + 2.6 * rnd(i, 21), y = air - go;
        if (y < 0) continue;
        const an = 6.2832 * (i + rnd(i, 22)) / many, r0 = 0.5 + 0.05 * go, z0 = (0.2 + 0.16 * rnd(i, 23) * big) * high;
        const v = 0.02 + 0.05 * rnd(i, 24), z = z0 + (0.10 + 0.10 * rnd(i, 25)) * y - 0.026 * y * y;
        timed(i, Math.cos(an) * (r0 + v * y), Math.sin(an) * (r0 + v * y), z, (0.006 + 0.011 * rnd(i, 26)) * aloft * smooth(0, 0.8, y));
      }
      const wets = wet * smooth(-0.02, 0.06, deep) * (o.stand / UP);
      for (let i = 0; i < DRIPS; i++) {
        // the wetter the letters the more of them, each of its full size; it gathers, and dries up, over some moments
        const asked = wets > 0.02 ? clamp01((wets - rnd(i, 31)) * 8) : 0;
        const here = drips[i] = entered ? asked : drips[i] + Math.max(-dt * 5, Math.min(dt * 5, asked - drips[i]));
        if (here <= 0) continue;
        // it gathers under a stroke, lets go, and falls
        const every = 3 + 3 * rnd(i, 32), k = a.beatPos / every + rnd(i, 33), n = Math.floor(k), y = (k - n) * every;
        const e = EDGES[Math.floor(rnd(n, 40 + i) * EDGES.length)];
        const lx = (e[0] + (e[1] - e[0]) * (0.08 + 0.84 * rnd(n, 60 + i))) / 600 - 1, ly = (150 - e[2]) / 600;
        const z0 = deep + ly * o.size, hang = every - 1.6, fell = Math.max(0, y - hang), r = 0.0065 * o.size / BIG * (0.7 + 0.6 * rnd(i, 34)) * smooth(0, hang, y) * here;
        timed(SPRAY + i, lx * o.size, 0, z0 - r * 0.6 - 0.12 * fell * fell, r);
      }

      // ---- the letters: a thump once a bar and a jump on every kick, while they stand in a groove ----
      if (a.onKick) rise = Math.max(rise, 0.006 * Math.min(1, int + 0.2));
      rise *= Math.exp(-dt * 7);
      u.lmThump.value = a.onBar && splashy ? 0.35 * Math.min(1, int + 0.2) : 0;
      const st = clamp01(o.stand / UP);
      u.lmLetA.value.set(o.size, o.stand, deep + rise * st + o.sea * 0.1 * Math.sin(u.lmFlow.value * 0.45), o.melt); // they ride the sea a little
      u.lmLetB.value.set((1 - st) * -0.06 + st * -0.055 * o.size, 0.056 * o.size + (1 - st) * rise, wet, o.lit * (1 - under));

      // ---- the metal ----
      const kick = clamp01(a.kick) * int, cam0 = u.lmCam.value;
      const hard = o.dance * kick;
      u.lmSea.value.set(o.swell, o.sea, o.spikes * (1 + o.crests * (0.75 * kick - 0.45)), o.reach); // in the storm they jump with the kick
      u.lmSpike.value.set(Math.min(0.92, o.lean), o.grid, hard, o.crests);
      u.lmGiant.value.set(0, 0, o.high + 0.012 * Math.sin(t * 1.3), o.giant * met * (1 + 0.05 * kick));
      // the great wave of each phrase of the storm: it comes from the horizon, breaks over the letters and sinks before it
      // reaches the camera
      // One that is on its way goes on when a cue moves the count; the next one comes with the next phrase line.
      const y16 = count - 16 * Math.floor(count / 16), slid = Math.abs(((y16 - waveAge - db + 24) % 16) - 8) > 0.5, calm = 8.8;
      waveAge = entered || !slid || o.sea < 0.002 || (waveAge > calm && (y16 > calm || y16 < 0.3)) ? y16 : waveAge + db;
      if (cued) waveBig = false; // (whatever phrase the cue leads to: only a wave that sets out there goes over the letters)
      const n16 = a.beatIndex - (s.source === 'decks' ? 16 : 0), strikes = ((n16 % 32) + 32) % 32 < 16; // (the phrases that lightning opens)
      if (entered || o.sea < 0.002 || waveAge < 0.3 || (waveAge > calm && under === 0)) { waveOf = Math.floor(count / 16); waveBig = waveAge < 1 && !strikes && s.beatsIn >= 12; } // (only one that sets out now; and none at the storm's very beginning: the drop has only just brought them up)
      if (slid) waveBig = false; // (after a cue it is out of its phrase: it rolls on, but sinks, and the letters stand)
      waveHigh = entered ? (waveBig ? 1 : 0) : waveHigh + Math.max(-0.7 * db, Math.min(0.7 * db, (waveBig ? 1 : 0) - waveHigh));
      const at0 = 2.1 - 0.32 * waveAge;
      const rogue = u.lmWave.value.set(at0, (ROGUE * big + (OVER - ROGUE) * waveHigh * smooth(1, 5.5, waveAge)) * clamp01(o.sea / SEA) * smooth(0, 3, waveAge) * smooth(-0.7, -0.15, at0), 0.17 + 0.09 * waveHigh * smooth(1, 5.5, waveAge), -cam0.y + 0.25 * Math.sin(waveOf * 2.4));
      // ---- the horses: on every second phrase line of the storm, the ones without a strike, a herd of them bursts out of
      // that wave and rides it in; in the second half of every phrase one after another rears up beside the letters ----
      const wx = Math.sin(rogue.w), wy = Math.cos(rogue.w); // out along the wave
      if (s.chapter === 'peak' && a.onBeat && met > 0.99) {
        const n = n16, at16 = ((n % 16) + 16) % 16, k = Math.floor(n / 16);
        const go = function (across: number, out: number, wait: number, len: number, size: number, lean: number, on: number, turn: number, low = 0): void {
          herd.send({ age: -wait, len, across, out, on, slant: rogue.w + cam0.y, turn, size, lean, low, base: 0 });
        };
        // (once each, however short a loop the DJ holds over their beat)
        // (none in the look from above: its picture ends under their heads)
        const room = at(PEAK, stormy).pitch! > 1.2 && o.pitch > 1.12;
        if (room && at16 === 1 && !strikes && a.beatPos - rode >= 7.5) {
          rode = Math.floor(a.beatPos);
          const side = k % 4 < 2 ? 1 : -1, len = 5.4;
          go(-0.62 * side, 1.58, 0, len, 0.62, 0.30, 0.21, -0.60 * side);
          go(0.04 * side, 1.78, 0.25, len, 0.58, 0.12, 0.21, 0.45 * side);
          go(0.72 * side, 1.52, 0.5, len, 0.60, 0.34, 0.21, 0.70 * side);
          if (s.drops > 1) { go(-1.30 * side, 1.9, 0.5, len, 0.60, 0.26, 0.21, -0.50 * side); go(1.34 * side, 2.0, 0.25, len, 0.62, 0.30, 0.21, 0.55 * side); }
        }
        if (room && (at16 === 8 || at16 === 11) && a.beatPos - reared >= 2.5) {
          reared = Math.floor(a.beatPos);
          const side = (at16 === 8 ? 1 : -1) * (k % 2 ? 1 : -1);
          // (where the wave has taken the letters down, one rears up in their place, close to us)
          if (at16 === 8 && under > 0.9) go(0.1 * side, 0.16, 0, 6.5, 0.62, 0.02, 0.03, 0.8 * side, 0.05);
          else go((0.42 + 0.22 * rnd(n, 41)) * side, 0.86 + 0.25 * rnd(n, 42), 0, 4.6, 0.62, 0.02, 0.05, (0.75 + 0.3 * rnd(n, 43)) * side);
        }
      }
      herd.step(db, s.chapter === 'peak', -cam0.y);
      const level = function (x: number, y: number): number { // the sea there: about, the horses need no more
        const d = (x * wx + y * wy - rogue.x) / (rogue.z * (x * wx + y * wy < rogue.x ? 0.7 : 1.3));
        return rogue.y * Math.exp(-d * d);
      };
      herd.place(a.beatPos, level, smooth(0.6, 1, met), db);
      herd.horses.forEach(function (h, i) { // the metal they throw off as they break through, and the ring they leave
        if (h.age <= 0 || h.age >= h.len) return;
        herd.spot(i, spot);
        if (h.age - db <= 0) push(spot.x, spot.y, 0.5, 8);
        if (h.age > h.len - 0.9 && h.age - db <= h.len - 0.9) push(spot.x, spot.y, 0.4, 8);
        const base = h.base, sec = h.age * 60 / a.bpm, there = smooth(0, 0.3, sec) * (1 - smooth(h.len - 1.5, h.len - 0.2, h.age)); // (they come and go with it)
        for (let j = 0; j < MANES; j++) {
          const an = 6.2832 * (j + rnd(j, 51 + i)) / MANES, v = (0.10 + 0.16 * rnd(j, 52)) * h.size / 0.5, vz = (0.62 + 0.55 * rnd(j, 53)) * h.size / 0.5;
          const z = vz * sec - BEAD_G * 0.55 * sec * sec;
          // (one that falls back goes under in the wave)
          if (base + z > 0 && there > 0) bead(spot.x + Math.cos(an) * (0.10 * h.size + v * sec), spot.y + Math.sin(an) * (0.10 * h.size + v * sec), base + z, h.size * (0.012 + 0.020 * rnd(j, 54)) * there);
        }
      });
      // (as the trace's camera: see mainImage)
      const c0 = u.lmCam.value, c1 = u.lmCamB.value, cp = Math.cos(c0.x), sp = Math.sin(c0.x), cy = Math.cos(c0.y), sy = Math.sin(c0.y), cr = Math.cos(c1.z), sr = Math.sin(c1.z);
      ahead.set(-sy * sp, cy * sp, -cp); up.set(-sy * cp, cy * cp, sp); right.set(cy, sy, 0);
      eye.set(sy * c0.z * sp + c1.x, -cy * c0.z * sp + c0.w, c0.z * cp + c1.y);
      const rx = right.clone();
      right.multiplyScalar(cr).addScaledVector(up, sr); up.multiplyScalar(cr).addScaledVector(rx, -sr);
      herd.draw(eye, right, up, ahead, Math.max(1, kit.w), Math.max(1, kit.h));
      const humps = u.lmHump.value.reduce(function (m, q) { return Math.max(m, q.z); }, 0);

      const columns = u.lmFall.value.reduce(function (m, q) { return Math.max(m, q.z > 0 && q.z < 3 ? q.w * 5.4 : 0); }, 0);
      const tall = u.lmSea.value.z;
      const top = 0.02 + 0.5 * o.swell + 1.7 * o.sea + rogue.y + humps + tall * (1.3 + hard + 1.25 * (1 - o.crests)) + u.lmRing.value.y + Math.max(u.lmCrown.value.y * 1.45, columns);
      const slope = 3 * o.swell + 8 * o.sea + 1.3 * rogue.y / rogue.z + 1.2 * u.lmRing.value.y / u.lmRing.value.z + (columns > 0 ? 1 : 0) + (humps > 0 ? 1 : 0); // off the spikes
      const cam = cam0, foot = -Math.sin(cam.x) * cam.z * 0.45; // Buffer B is finest between the camera and what it looks at
      u.lmBake.value.set(o.lx - Math.sin(cam.y) * foot, o.ly + Math.cos(cam.y) * foot, Math.max(0.3, 1 / Math.sqrt(1 + slope * slope)), top);

      // ---- the light ----
      vocal += ((s.vocal || 0) - vocal) * (1 - Math.exp(-dt * 3));
      // the lights turn a step on every bar; a light sweeps across the letters through the bar
      if (a.onBar) spinTarget += BAR_TURN * Math.min(1, int + 0.2) * o.glow;
      u.lmSpin.value += (spinTarget - u.lmSpin.value) * (1 - Math.exp(-dt * 4));
      if (spinTarget > 600) { spinTarget -= 2 * Math.PI * 90; u.lmSpin.value -= 2 * Math.PI * 90; }
      u.lmSweep.value = -1.4 + 2.8 * (1 - Math.pow(1 - Math.min(1, a.barPhase * 1.6), 3));
      // (while the wave has the letters under, it and the horse before us fill the picture with mirrors: their light beats softer)
      u.lmLift.value = 0.25 * a.beat * int * (0.35 + 0.65 * o.pulse) * (1 - 0.5 * under);
      u.lmPulse.value = a.beat * int * o.pulse * (1 - 0.5 * under);
      u.lmDawn.value = o.dawn;
      u.lmShade.value = o.shade * clamp01(o.lit) * (1 - under) * Math.sin(o.stand);
      // lightning: one hit on every second bar line of the storm, on every one near its end
      boltAge += dt;
      if (a.onBar && o.clouds > 0.6 && Math.floor(a.beatIndex / 4) % (s.chapter === 'peak' && s.p > 0.7 ? 1 : 2) === 0) { // the bars count from the drop
        boltAge = 0; boltSeed = (boltSeed + 7.31) % 97;
        boltAz = -cam.y + (rnd(boltSeed, 1) < 0.5 ? -1 : 1) * (0.12 + 0.3 * rnd(boltSeed, 2));
      }
      const wetter = 1 - 0.45 * soaked; // (the wave has just gone over it all: wet metal throws lightning back harder)
      u.lmBolt.value.set(boltAz, Math.exp(-boltAge * 5.5) * wetter, boltSeed, flash * Math.exp(-struck * 3) * wetter);
      u.lmTune.value.set(o.steep, o.dust, o.haze, 0.5 * kick);
      u.lmPost.value.set(o.dof, o.focus);
      kit.bloom = o.bloom;
      kit.split = o.split;
      // colour routing: some phrases mix in the original's rainbow film, and the second time round
      // (a palette with little colour of its own gets some always: oil on chrome)
      const hue = function (c: THREE.Color): number { const m = Math.max(c.r, c.g, c.b, 1e-4); return (m - Math.min(c.r, c.g, c.b)) / m; };
      const pale = 1 - clamp01((hue(f.colors.a) + hue(f.colors.b) + hue(f.colors.c)) / 1.5);
      const dim = 1 - 0.4 * pale; // white light is far brighter to the eye than the same of a colour
      u.lmLight.value.set(o.lamps * dim, o.glow * dim, o.oil * (1 + 0.5 * vocal), o.clouds);
      u.lmOut.value.set(o.trace, o.outline, o.bars * dim, a.beatPhase);
      const wantRainbow = Math.max(0.2 * pale, s.chapter === 'groove' && f.variant % 3 === 2 ? 0.45 : s.chapter === 'breakdown' && s.drops > 0 ? 0.35 : 0);
      u.lmRainbow.value += (wantRainbow - u.lmRainbow.value) * (entered ? 1 : 1 - Math.exp(-dt * 0.5));
      u.lmPushes.value = pushes;
      u.lmBeads.value = beads;
    },
  });
  const passes = scene.passScenes.bind(scene);
  return Object.assign(scene, {
    moves: MOVES, story: { drop: 'own' as const }, herd, hint: new LiquidMetalHint(herd), stock: own,
    passScenes: function () { return passes().concat(herd.scene); },
    load: function () {
      const c = pageRenderer && pageRenderer.domElement;
      if (c) c.addEventListener('webglcontextrestored', function () { herd.restored(); });
      return Promise.all([own.load(), rain.load()]).then(function () { /* both are in */ });
    },
  });
}
