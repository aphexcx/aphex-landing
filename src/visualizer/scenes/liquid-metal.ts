// Liquid Metal: ported from 'Liquid metal pour' by JJCreate, shadertoy.com/view/sXy3Wd
// (Common, Buffer A and Image, through the Shadertoy kit). A pool of iridescent liquid metal under
// studio lights. Added for the page: the Aphex logo stands in the pool as polished chrome letters
// that the metal pours around and mirrors; each kick splashes the metal and throws up beads, each
// bar the letters thump and a logo-shaped swell runs out through the metal; the kick, bar, bands,
// breakdowns and drops drive the splashes, the lights and the flow in place of the microphone; the
// oil-film colours come from the live palette; the camera glides, one look a phrase, between the
// original's straight-down view and tilted looks over the pool. Its own exit and entrance: the metal drains
// away into the letters' feet, and pours back out from under them across the pool's bare floor.

import * as THREE from 'three';
import { LETTERS } from '../logo';
import { Frame, Moves } from '../scene';
import { ShadertoyScene } from './shadertoy-kit';

// logo.ts's polygons as GLSL for the Image pass: every corner in one array, one distance call per polygon.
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

// ---- Common (the original's, then the page's additions below the line) ----
const COMMON = String.raw`
// liquid metal. the sheen layer from trippy, but as an actual surface you can stir
// tweak these

#define MATERIAL  3       // 0 liquid gold, 1 chrome, 2 mercury, 3 prismatic
#define FLOW      .23     // how fast the slow swell moves
#define SWELL     1.      // size of the slow swell
#define DAMP      .992    // ripple fade, closer to 1 = longer
#define BRUSH     6.      // mouse stir size, pixels
#define SPIN      .04     // how fast the studio lights turn
#define AUDIO     1       // 0 = ignore the music on iChannel1
#define AUDIO_AMT 1.      // how hard the kicks splash

float h21(vec2 p){ vec3 q = fract(p.xyx*.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }

// ---- the page's additions ----
uniform float lmSplashNow; // the kick's splash this frame: its strength (the scene sets it from the kick)
uniform float lmThump;   // the letters thump: > 0 on the frame a bar starts (and at the drop)
uniform float lmDrip;    // a drip lands this frame (every other beat in breakdowns, and on each phrase)
uniform vec2 lmDripAt;   // where, in pool units
uniform float lmSpin;    // the studio lights' turn, radians (a step on every bar)
uniform float lmLift;    // the lights' beat lift
uniform float lmSweep;   // a light sweeps across the letters once a bar: -1 .. 1
uniform float lmRise;    // the letters jump on the kick and surge up out of the metal at the drop
uniform float lmRainbow; // how much of the original's rainbow film is mixed into the palette's
uniform vec4 lmCam;      // pitch from straight down, yaw, distance, look-at y
uniform vec4 lmSplash;   // the last two kick splashes: xy where (pool units) ...
uniform vec4 lmSplashB;  // ... and zw of lmSplash = seconds since each, strength; lmSplashB = the one before
uniform float lmCalm;    // 0 while the kick is in, 1 in a breakdown (eased): the studio dims, the letters stay lit
uniform float lmFlow;    // how far the metal has streamed toward the viewer, as drawn (set by the scene: never back)
uniform vec3 lmFront;    // its own exit and entrance: x = how far out from the letters the metal reaches, y = the
                         // width of its edge (both shares of what the camera sees; x >= 2: all of it, no move of
                         // mine), z = the farthest the camera sees, in pool units

#define SIM_H 600.       // the ripple grid's height in texels, whatever the screen's size
#define SIM_EXT 1.       // it covers pool y -1 .. 1 (x by the screen's aspect)
#define LOGO_S .5        // the logo's half width in pool units (1 = the screen's height, seen straight down)

// The ripple grid sits in the corner of Buffer A, so it is the same grid at every screen size.
vec2 simSize(){ float h = min(SIM_H, iResolution.y); return floor(vec2(h*iResolution.x/iResolution.y, h)); }
// Signed distance to the logo in pool units, negative inside.
float logoD(vec2 q){ return aphexLogoDist(q/LOGO_S)*LOGO_S; }
// Bead fi of a kick's splash at 'at' (strength amp): its launch, xy across the pool and z up, per second.
// It falls under BEAD_G and lands back in the metal after z/BEAD_G seconds.
#define BEAD_G 1.6
vec3 beadLaunch(vec2 at, float amp, float fi){
    float a = h21(at*91.7 + fi)*6.2832, v = .1 + .2*h21(at.yx*53.1 + fi*1.7);
    return vec3(cos(a)*v, sin(a)*v, (.45 + .35*h21(vec2(fi, at.x*17.3)))*amp);
}

// ---- its own exit and entrance: the metal drains into the letters' feet and pours back out from under them ----
#define POUR_CAP .42    // the metal wells up from under the letters' midline, pool x -CAP .. CAP
#define POUR_LOBE .22   // how far the swell's folds push the metal's front out (pool units): it flows in lobes
#define SWELL_MAX .93   // the swell's highest (.6 + .25 + .08): pourWet(q, SWELL_MAX) is the metal SURELY at q
// how far out a spot lies from where the metal wells up, as the vector from the nearest point of the midline
// (a smooth field, so the front stays round; the logo's own field is stepped past its box)
vec2 pourOut(vec2 q){ return vec2(max(abs(q.x) - POUR_CAP, 0.)*sign(q.x), q.y); }
// how much metal lies at q, the swell there h0: 1 where the front has passed it. A spot past what the camera sees
// counts as at its edge, so it is metal with the rest (the walls' grazing reflections reach out there).
float pourWet(vec2 q, float h0){
    return smoothstep(0., 1., (lmFront.x - min((length(pourOut(q)) + POUR_LOBE*h0)/lmFront.z, 1.))/lmFront.y);
}
`;

// ---- Buffer A: the ripples. x = height, y = last height ----
const BUF_A = String.raw`
// ripples. x = height, y = last height. iChannel0 = buf A. The page's beat stands in for the music.

void mainImage(out vec4 o, in vec2 fc){
    vec2 S = simSize();
    if(fc.x > S.x || fc.y > S.y){ o = vec4(0); return; }
    ivec2 ip = ivec2(fc), m = ivec2(S) - 1;
    // (the original's guard on the first two frames is gone: the kit clears this buffer before the scene's first frame, and
    // the guard threw away the pushes of the first two frames: the drop's thump when the show cuts in on a drop)
    vec2 c = texelFetch(iChannel0, ip, 0).xy;
    float n = texelFetch(iChannel0, clamp(ip + ivec2(1, 0), ivec2(0), m), 0).x
            + texelFetch(iChannel0, clamp(ip - ivec2(1, 0), ivec2(0), m), 0).x
            + texelFetch(iChannel0, clamp(ip + ivec2(0, 1), ivec2(0), m), 0).x
            + texelFetch(iChannel0, clamp(ip - ivec2(0, 1), ivec2(0), m), 0).x;
    float h = (n*.5 - c.y)*DAMP;
    float tpu = S.y/(2.*SIM_EXT);   // texels per pool unit
    float br = BRUSH*tpu/450.;      // the brush, scaled from the 450-pixel editor it was tuned in
    vec2 q = (fc - .5*S)/tpu;       // this texel in the pool
    // its own exit and entrance: every push lands only where the metal surely is (none on the bare floor, so no
    // ripple waits there for the metal to come); 1 while no move of mine plays
    float sure = 1.;
    if(lmFront.x < 2.) sure = pourWet(q, SWELL_MAX);

    // (the original's 'drip now and then' is out: as written it pushed for 5 s, not 0.05, a pit 20 times a kick's
    // depth; even put right it lands off the beat. The phrase's drip and the breakdown's drips do its job on the beat.)
    // extra splashes on the kicks: the strength comes from the page's kick, frame by frame (the scene sets it)
    if(lmSplashNow > 0.){
        vec2 d = (q - lmSplash.xy)*tpu; // where the page threw it, so the beads fly from the same spot
        h -= sure*lmSplashNow*exp(-dot(d, d)/(br*br*1.5));
    }
    // breakdown drips: one clean ring at a time
    if(lmDrip > 0.){
        vec2 d = (q - lmDripAt)*tpu;
        h -= sure*lmDrip*exp(-dot(d, d)/(br*br*1.2));
    }
    // the beads land: a small ring where each one falls back in
    for(int s = 0; s < 2; s++){
        vec4 sp = s == 0 ? lmSplash : lmSplashB;
        if(sp.w <= 0. || sp.z > .8) continue;
        for(int i = 0; i < 10; i++){
            vec3 L = beadLaunch(sp.xy, sp.w, float(i));
            float tl = L.z/BEAD_G;
            if(sp.z >= tl && sp.z - min(iTimeDelta, .1) < tl){ // the frame hook ages splashes by at most .1 s a frame
                vec2 d = (q - sp.xy - L.xy*tl)*tpu;
                h -= sure*.35*exp(-dot(d, d)/(br*br*.35));
            }
        }
    }
    // the letters thump: a broad logo-shaped swell runs out from them
    float ld = logoD(q);
    if(lmThump > 0.){
        float x = ld*tpu/9. - 1.;
        h -= sure*lmThump*exp(-x*x);
    }
    // the logo is solid: the metal pours around it
    h *= smoothstep(0., 1.5/tpu, ld);
    // the grid's border soaks waves up, so nothing bounces off its edge
    float de = min(min(fc.x, S.x - fc.x), min(fc.y, S.y - fc.y));
    h *= mix(.93, 1., smoothstep(0., 48., de));
    o = vec4(h, c.x, 0, 1);
}
`;

// ---- Image ----
const IMAGE = String.raw`
// iChannel0 = buf A (linear, clamp). iTime here is the set's travel: it slows right down in breakdowns.

float noise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    f = f*f*(3. - 2.*f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.), f.x), f.y);
}

// slow swell, warped so it pools and folds
float swell(vec2 p, float t){
    vec2 q = vec2(noise(p + t*.3), noise(p + 5.2 - t*.2));
    p += 1.6*q;
    return noise(p*1.3 + t*.1)*.6 + noise(p*2.7 - t*.15)*.25 + noise(p*5.3)*.08;
}

// studio seen from below: strip lights, a soft box and a ring round the top
vec3 env(vec3 r, float t){
    vec2 s = r.xy/(1. + max(r.z, -.9));
    float a = t*SPIN*6.2832 + lmSpin, c0 = cos(a), s0 = sin(a);
    s = mat2(c0, s0, -s0, c0)*s;
    float l = length(s);
    vec3 c = vec3(.05, .055, .07) + vec3(.6, .65, .75)*smoothstep(.2, 1., l)*smoothstep(1.6, 1., l);
    c += vec3(.3, .2, .1)*smoothstep(1.2, 1.8, l);
    c += vec3(1.3)*smoothstep(.12, .0, abs(s.x - .38))*smoothstep(.7, .5, abs(s.y));
    c += vec3(1.)*smoothstep(.09, .0, abs(s.y + .45))*smoothstep(.8, .6, abs(s.x));
    c += vec3(1.1)*smoothstep(.06, 0., abs(l - .8));
    vec2 b = abs(s - vec2(-.3, .25)) - vec2(.15, .09);
    c += vec3(1.4)*smoothstep(.1, -.02, max(b.x, b.y));
    return c*(1. + lmLift);
}

// how far the metal has streamed toward the viewer, in beats of travel (the scene works it out: see flowStep)
float flow(){ return lmFlow; }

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

// ---- its own exit and entrance: the metal drains into the letters' feet and pours back out from under them ----
// (the front's field, pourOut and pourWet, is in Common: Buffer A gates its pushes by it too)
#define POUR_LIP .7     // how steeply the metal's rounded lip falls away at its front
// the pool's bare floor where the metal is not: black glass, the studio faint in it
vec3 bareFloor(vec3 rd){ return env(reflect(rd, vec3(0, 0, 1)), iTime)*.11; }

// ---- the letters: chrome, standing LZ out of the metal, their edges rounded ----
#define LZ .028
#define RB .010
float sdLogo(vec3 p){
    float ld = logoD(p.xy);
    // faces pillowed a little, so they catch the studio's lights across their width
    vec2 w = vec2(ld + RB, p.z - LZ - lmRise - .006*smoothstep(0., -.03, ld) + RB);
    return min(max(w.x, w.y), 0.) + length(max(w, 0.)) - RB;
}
// The letters' exact outline, for their surface and its normal: logo.ts's own polygons (LETTERS, SVG units,
// viewBox 1200x300), written in here when the module loads. The distance field finds the letters (the march);
// this settles the hit and shades it, since the field's 8-bit steps would band the light on the bevels.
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
float logoDExact(vec2 q){
    vec2 p = vec2(q.x/LOGO_S*600. + 600., 150. - q.y/LOGO_S*600.); // pool units to SVG units
    float d = 1e9;
${LOGO_POLY_CALLS}
    return d/600.*LOGO_S;
}
float sdLogoSmooth(vec3 p){
    float ld = logoDExact(p.xy);
    vec2 w = vec2(ld + RB, p.z - LZ - lmRise - .006*smoothstep(0., -.03, ld) + RB);
    return min(max(w.x, w.y), 0.) + length(max(w, 0.)) - RB;
}
vec3 logoNormal(vec3 p){
    const vec2 k = vec2(1, -1)*.0015;
    return normalize(k.xyy*sdLogoSmooth(p + k.xyy) + k.yyx*sdLogoSmooth(p + k.yyx) + k.yxy*sdLogoSmooth(p + k.yxy) + k.xxx*sdLogoSmooth(p + k.xxx) + vec3(0, 0, 1e-7));
}
// ray against the letters' box, then a short march; returns t or -1. px = a pixel's angle (0: no edge
// smoothing); tc and cov say where a ray that missed passed closest to the letters and how much of its pixel
// they would cover there, so the outline can be smoothed.
float hitLogo(vec3 ro, vec3 rd, float tEnd, float px, out float tc, out float cov){
    tc = -1.; cov = 0.;
    vec3 bmin = vec3(-LOGO_S - .02, -LOGO_S*.25 - .02, -.01), bmax = vec3(LOGO_S + .02, LOGO_S*.25 + .02, LZ + lmRise + .008); // above the pillowed faces
    vec3 ir = 1./mix(rd, vec3(1e-6), lessThan(abs(rd), vec3(1e-6))); // no 0 x inf at the box's planes
    vec3 t0 = (bmin - ro)*ir, t1 = (bmax - ro)*ir;
    vec3 tn = min(t0, t1), tf = max(t0, t1);
    float a = max(max(tn.x, tn.y), max(tn.z, 0.)), b = min(min(tf.x, tf.y), min(tf.z, tEnd));
    if(a > b) return -1.;
    float t = a, kmin = 1e3;
    for(int i = 0; i < 56; i++){
        float d = sdLogo(ro + rd*t);
        float eps = px > 0. ? px*t*.25 : .0003 + t*.0004;
        if(d < eps) return t;
        if(px > 0.){
            float k = d/(px*t);
            if(k < kmin){ kmin = k; tc = t; }
        }
        t += d;
        if(t > b) break;
    }
    cov = tc > 0. ? clamp(.75 - kmin, 0., 1.) : 0.;
    return -1.;
}

// the pool's height field's slope at q: the slow swell, the ripples, the meniscus at the letters
// (gs: the swell's own slope there, for the pour's front)
vec2 poolSlope(vec2 q, float e, float t, vec2 S, vec2 R, out float h0, out vec2 gs){
    vec2 sp = (q + vec2(0., flow()*.03))*2.2/SWELL;
    float ld = logoD(q);
    float calm = .35 + .65*smoothstep(0., .05, ld);
    h0 = swell(sp, t);
    float hx = swell(sp + vec2(e*2.2/SWELL*2., 0), t);
    float hy = swell(sp + vec2(0, e*2.2/SWELL*2.), t);
    gs = vec2(hx - h0, hy - h0)/(e*2.);
    vec2 g = gs*.12*calm;
    // ripples, from the grid in the corner of Buffer A
    float tpu = S.y/(2.*SIM_EXT);
    vec2 su = (q*tpu + .5*S)/R, tx = 1./R;
    float wl = texture(iChannel0, su - vec2(tx.x, 0)).x, wr = texture(iChannel0, su + vec2(tx.x, 0)).x;
    float wd = texture(iChannel0, su - vec2(0, tx.y)).x, wu = texture(iChannel0, su + vec2(0, tx.y)).x;
    vec2 inGrid = .5*S/tpu - abs(q);
    float edge = smoothstep(.04, .3, min(inGrid.x, inGrid.y));
    g += vec2(wr - wl, wu - wd)*.25*edge;
    // the meniscus: the metal climbs the letters' sides
    float es = .004;
    float m0 = exp(-max(ld, 0.)/.012);
    float mx = exp(-max(logoD(q + vec2(es, 0)), 0.)/.012), my = exp(-max(logoD(q + vec2(0, es)), 0.)/.012);
    g += vec2(mx - m0, my - m0)/es*.012;
    return g;
}

// the metal's colour for a ray rd meeting the surface with slope g (the original's shading)
vec3 metal(vec3 rd, vec2 g, float h0, vec3 c){
    vec3 n = normalize(vec3(-g, 1));
    float fr = pow(clamp(1. - dot(n, -rd), 0., 1.), 5.); // clamped: 1 - dot can dip under 0
    vec3 tint;
    if(MATERIAL == 0) tint = vec3(1, .76, .33);
    else if(MATERIAL == 1) tint = vec3(.95, .96, .98);
    else if(MATERIAL == 2) tint = vec3(.78, .8, .84);
    else {
        // oil film, colour from how thick it is
        float th = h0*3. + dot(g, g)*2. + iTime*.05;
        tint = film(th);
    }
    vec3 col = c*mix(mix(tint*tint, tint, smoothstep(.2, 1., c.g)), vec3(1), fr*.6);
    if(MATERIAL == 2) col = mix(col, vec3(dot(col, vec3(.33))), .4)*1.05;
    if(MATERIAL == 1) col = pow(col, vec3(1.25))*1.2;
    // brushed streak along the swell
    float an = pow(abs(dot(normalize(g + 1e-5), normalize(vec2(1, .4)))), 24.);
    col += tint*an*length(g)*.6;
    return col;
}

// the letters' own key light: hung where the camera sees it in their faces (set in mainImage)
vec3 gKey = vec3(0, 0, 1);

// chrome letters: the studio, the light that sweeps across them each bar, the metal they stand in
vec3 chrome(vec3 pos, vec3 rd, vec3 n, float t, bool deep){
    vec3 r = reflect(rd, n);
    vec3 c;
    if(r.z < 0. && deep){
        // a wall looking down at the pool: the metal, mirrored
        vec2 qq = pos.xy + r.xy*(pos.z/max(-r.z, .05));
        float h0;
        vec2 g = vec2(0);
        vec2 sp = (qq + vec2(0., flow()*.03))*2.2/SWELL;
        h0 = swell(sp, t);
        float e = .004;
        g = vec2(swell(sp + vec2(e*2.2, 0), t) - h0, swell(sp + vec2(0, e*2.2), t) - h0)/e*.12;
        vec3 rn = normalize(vec3(-g, 1));
        c = metal(r, g, h0, env(reflect(r, rn), iTime));
        // while the metal is away the walls mirror the bare floor where it has gone
        if(lmFront.x < 2.) c = mix(bareFloor(r), c, pourWet(qq, h0));
    } else c = env(r, iTime);
    float fr = pow(clamp(1. - dot(n, -rd), 0., 1.), 5.); // clamped: 1 - dot can dip under 0
    float face = smoothstep(.6, .95, n.z);
    vec2 lp = pos.xy/LOGO_S;
    // brushed metal in the palette's light colours, darker toward the letters' feet
    vec3 alb = disp(mix(aphexColC, aphexColA, clamp(.6 + 2.4*lp.y, 0., 1.)));
    float brush = .65 + .35*noise(vec2(lp.x*5., lp.y*300.));
    vec3 col = c*mix(mix(vec3(.6), alb, .5), vec3(1), fr);
    // an anodised film over the faces: the palette's colours, shifting with the angle they are seen from
    vec3 an = film(dot(n, -rd)*1.8 + lp.x*.4 + iTime*.03);
    col += mix(alb, an, .6)*brush*.26*face;
    // the key light's broad reflection
    float key = pow(max(dot(r, gKey), 0.), 10.);
    col += mix(an, vec3(1), .45)*key*.55*brush;
    // the sweep: a soft bar of light gliding over the faces once a bar
    float sx = lp.x - lmSweep*1.3 + lp.y*1.2;
    float sw = exp(-sx*sx/.012)*face;
    col += mix(disp(aphexColA), vec3(1), .5)*sw*(.6 + .6*aphexInt);
    // the drop: the letters flare and cool over a couple of seconds
    col += mix(disp(aphexColA), vec3(1), .3)*aphexDrop*.55*face;
    return col;
}

// metal beads thrown up by a kick's splash: ten little chrome spheres on ballistic arcs
void beads(vec3 ro, vec3 rd, vec4 sp, float amp, inout float tBest, inout vec3 col){
    float age = sp.z;
    // (its own exit and entrance: amp is the splash's strength as decided on its kick's frame, 0 for a kick on the
    // bare floor, so such a splash never throws a bead however the metal comes after)
    if(age > .55 || amp <= 0.) return;
    for(int i = 0; i < 10; i++){
        float fi = float(i);
        vec3 L = beadLaunch(sp.xy, amp, fi);
        vec3 c = vec3(sp.xy + L.xy*age, L.z*age - BEAD_G*age*age);
        if(c.z < 0.) continue;
        // each bead is drawn as the metal surely under it now: it shrinks away over the bare floor (a drain passing
        // under it, or flying out past the metal's edge); 1 while no move of mine plays
        float vb = lmFront.x < 2. ? pourWet(c.xy, SWELL_MAX) : 1.;
        if(vb <= 0.) continue;
        float rad = .0075*(1. - age*1.2)*(.6 + .6*h21(vec2(fi*3.3, 1.)))*vb;
        vec3 oc = ro - c;
        float b = dot(oc, rd), cc = dot(oc, oc) - rad*rad, hh = b*b - cc;
        if(hh > 0.){
            float tt = -b - sqrt(hh);
            if(tt > 0. && tt < tBest){
                tBest = tt;
                vec3 nn = normalize(ro + rd*tt - c);
                vec3 rr = reflect(rd, nn);
                float fr = pow(clamp(1. - dot(nn, -rd), 0., 1.), 3.);
                col = env(rr, iTime)*mix(film(fi*.21 + age), vec3(1), fr) + disp(aphexColA)*.15;
            }
        }
    }
}

void mainImage(out vec4 O, in vec2 fc){
    vec2 R = iResolution.xy;
    vec2 uv = fc/R;
    vec2 p = (fc - .5*R)/R.y;
    float t = iTime*FLOW;
    vec2 S = simSize();

    // the camera: straight down at distance 1/.6 is the original's view (the pool under pixel p is p)
    float cp = cos(lmCam.x), spt = sin(lmCam.x), cy = cos(lmCam.y), sy = sin(lmCam.y);
    vec3 fw = vec3(0, spt, -cp), up = vec3(0, cp, spt), rt = vec3(1, 0, 0);
    vec3 ro = vec3(0, -lmCam.z*spt, lmCam.z*cp);
    mat2 yr = mat2(cy, sy, -sy, cy);
    fw.xy = yr*fw.xy; up.xy = yr*up.xy; rt.xy = yr*rt.xy; ro.xy = yr*ro.xy;
    ro.y += lmCam.w;
    vec3 rd = normalize(rt*p.x*.6 + up*p.y*.6 + fw);
    gKey = normalize(vec3(fw.x + .22*sin(lmSpin*.7), fw.y + .12*cos(lmSpin*.5), -fw.z));

    // the pool
    float tP = ro.z/max(-rd.z, 1e-3);
    vec2 q = ro.xy + rd.xy*tP;
    float e = tP*.6/R.y;     // a pixel, in pool units, where this ray meets the pool
    float h0;
    vec2 gs;
    vec2 g = poolSlope(q, max(e, .0008), t, S, R, h0, gs);
    float ld = logoD(q);
    // its own exit and entrance: the metal reaches only so far out from the letters, its front a rounded lip that
    // falls away outward (so the studio's lights roll along it); skipped while no move of mine plays
    float wet = 1.;
    if(lmFront.x < 2.){
        wet = pourWet(q, h0);
        vec2 po = pourOut(q);
        vec2 gf = po/max(length(po), 1e-4) + POUR_LOBE*gs;
        // (let go along the midline, where its lean away from the letters turns over in the gaps between them)
        g -= gf/max(length(gf), 1e-4)*POUR_LIP*4.*wet*(1. - wet)*smoothstep(0., .03, length(po));
    }
    vec3 n = normalize(vec3(-g, 1));
    vec3 r = reflect(rd, n);
    vec3 c = env(r, iTime);
    // the letters, mirrored in the metal near them
    if(ld < .25 && r.z > 0.){
        float tc, cov;
        float th = hitLogo(vec3(q, 0.), r, 1., 0., tc, cov);
        if(th > 0.){
            vec3 hp = vec3(q, 0.) + r*th;
            c = chrome(hp, r, logoNormal(hp), t, false);
        }
    }
    vec3 col = metal(rd, g, h0, c);
    float bass = 0.;
#if AUDIO
    bass = aphexBass*aphexInt*AUDIO_AMT;
#endif
    col *= 1. + bass*.4;
    // where the metal is not, the pool's bare floor
    if(lmFront.x < 2.) col = mix(bareFloor(rd), col, wet);
    // breakdowns: the studio's lights go down over the pool
    col *= 1. - .5*lmCalm;
    // the letters hide the studio from the metal beside them, and cast a soft shadow down the pool
    float ao = min(smoothstep(0., .07, ld), .3 + .7*smoothstep(0., .06, logoD(q + vec2(-.01, .03))));
    col *= mix(.15, 1., ao);
    // light leaks from under the letters
    col += disp(aphexColA)*exp(-max(ld, 0.)/.007)*(.18 + .5*aphexBeat);
    col += disp(aphexColB)*exp(-max(ld, 0.)/.05)*.05*(.5 + aphexBeat);

    // the letters themselves
    float tc, cov;
    float tl = hitLogo(ro, rd, tP, .6/R.y, tc, cov);
    if(tl > 0. || cov > 0.){
        // settle the hit onto the smooth surface, so the bevels do not step with the field's texels
        if(tl > 0.) for(int j = 0; j < 3; j++) tl += sdLogoSmooth(ro + rd*tl);
        vec3 hp = ro + rd*(tl > 0. ? tl : tc);
        vec3 lc = chrome(hp, rd, logoNormal(hp), t, true);
        // where the letters meet the metal, a line of light
        lc += disp(aphexColA)*exp(-max(hp.z, 0.)/.006)*(.25 + .6*aphexBeat);
        col = mix(col, lc, tl > 0. ? 1. : cov);
        if(tl > 0.) tP = tl;
    }
    beads(ro, rd, lmSplash, lmSplash.w, tP, col);
    beads(ro, rd, lmSplashB, lmSplashB.w, tP, col);

    // depth: haze over the far pool
    float fog = 1. - exp(-max(tP - 1.9, 0.)*.45);
    col = mix(col, disp(aphexColC)*.12 + vec3(.02), fog);

    // dust in the studio's air, three layers between the camera and the metal
    for(int i = 0; i < 3; i++){
        float fi = float(i);
        float z = .25 + fi*.42;
        float tz = (z - ro.z)/rd.z;
        if(tz <= 0. || tz >= tP) continue;
        vec2 dpos = (ro.xy + rd.xy*tz)*(7. - fi*1.6) + vec2(iTime*(.05 + fi*.03), -iTime*.04);
        vec2 id = floor(dpos), f = fract(dpos) - .5;
        float hsh = h21(id + fi*17.);
        vec2 o = vec2(h21(id + 3.1 + fi), h21(id + 7.7 + fi)) - .5;
        float sz = .03 + .07*fi;               // the near layer is out of focus: big and soft
        float d = length(f - o*.6);
        float tw = .5 + .5*sin(iTime*3. + hsh*40.);
        float a = (1. - smoothstep(sz*.2, sz, d))*step(.72, hsh)*(.35 + .65*tw)*(.25 + .75*aphexHigh)/(1. + fi*1.5);
        col += mix(disp(aphexColA), vec3(1), .4)*a*.5;
    }

    col = 1. - exp(-col*1.3);
    col *= .7 + .3*pow(16.*uv.x*uv.y*(1. - uv.x)*(1. - uv.y), .2);
    O = vec4(col, 1);
}
`;

// The camera's looks: pitch from straight down, yaw, distance, look-at y. One per phrase, glided between.
const LOOKS: number[][] = [
  [0.0, 0.0, 1 / 0.6, 0.0],   // the original's: straight down
  [0.74, 0.16, 1.62, 0.04],   // tilted, from the lower left: the pool runs off to a haze
  [0.22, -0.12, 1.3, 0.0],    // close, a little tilted
  [0.92, -0.2, 1.45, 0.04],   // low over the metal
];
const BREAK_LOOK = [0.12, 0.0, 1.95, 0.0]; // breakdowns: wide, from nearly straight above
const BAR_TURN = 0.35; // radians the lights turn on each bar

// ---- Its own exit and entrance (transitions-interface.md) ----
// The metal drains away into the letters' feet, and pours back out from under them: the letters stand on the pool's
// bare floor (black glass under the studio, their light still leaking out beneath them) while it is away. The
// drain is gentle at a breakdown and at a phrase; the pour is slow at a breakdown, quicker at a return and a phrase,
// and on a drop it floods out from under the letters with the drop's shockwave, inside the kick's beat.
const MOVES: Moves = {
  exit: { break: { own: 8, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
  arrive: {
    drop: { own: 1, under: 'cut' }, break: { own: 12, under: 'fade' },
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
 * How far out from the letters the metal reaches, and its edge's width: [front, edge], as shares of what the camera
 * sees (front 0: no metal left; 1 + edge: all of it). A pure function of the frame's exit and arrive, so a change
 * that runs back pours the metal back; [POUR_FULL, 0] while no own move of mine plays, and at exit 0 and arrive 1.
 * The drain sets off gently and the last of the metal slips in under the letters; the pour wells up at once and
 * slows as it reaches the far pool.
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
const POUR_CAP = 0.42; // as the GLSL's: the metal wells up from under the letters' midline, pool x -CAP .. CAP
const SWELL_MAX = 0.93; // as the GLSL's: the swell's highest
const THUMP_REACH = 0.24; // the letters' thump ring's farthest from their midline (its peak .03 out of the outline, +1 width)
/** The metal SURELY at pool spot (x, y) for the front `fr` (lmFront): the shader's pourWet at the swell's highest. */
function pourSureAt(fr: THREE.Vector3, x: number, y: number): number {
  if (fr.x >= 2) return 1;
  const d = Math.sqrt(Math.pow(Math.max(Math.abs(x) - POUR_CAP, 0), 2) + y * y);
  const k = Math.min(1, Math.max(0, (fr.x - Math.min((d + POUR_LOBE * SWELL_MAX) / fr.z, 1)) / fr.y));
  return k * k * (3 - 2 * k);
}
/**
 * The farthest out from where the metal wells up (the distance to the letters' midline, the shader's pourOut, pool
 * units) that the camera lmCam sees on a screen of this aspect. The distance to a segment is convex, so its most
 * over the pool the screen sees is at one of the four corners' rays (as the shader casts them). A ray that grazes
 * the pool counts as reaching 4 out (the haze hides the rest).
 */
export function seenReach(cam: THREE.Vector4, aspect: number): number {
  const cp = Math.cos(cam.x), sp = Math.sin(cam.x), cy = Math.cos(cam.y), sy = Math.sin(cam.y);
  const ox = sy * cam.z * sp, oy = -cy * cam.z * sp + cam.w, oz = cam.z * cp;
  let most = 0;
  for (let i = 0; i < 4; i++) {
    const px = (i & 1 ? 0.5 : -0.5) * aspect * 0.6, py = (i & 2 ? 0.5 : -0.5) * 0.6;
    // rt * px + up * py + fw before the yaw (rt = x, up = (0, cp, sp), fw = (0, sp, -cp)), then the yaw on xy
    const dx = px, dy = cp * py + sp, dz = sp * py - cp;
    const rx = cy * dx - sy * dy, ry = sy * dx + cy * dy;
    let qx: number, qy: number;
    if (dz < -1e-3) { qx = ox + rx * oz / -dz; qy = oy + ry * oz / -dz; } else { qx = 4; qy = 4; }
    const bx = Math.max(Math.abs(qx) - POUR_CAP, 0);
    most = Math.max(most, Math.min(4, Math.sqrt(bx * bx + qy * qy)));
  }
  return most;
}

/** A spot in the pool off the letters (their box, with a margin), anywhere else within x and y (pool units). */
function offLetters(out: { x: number; y: number }, xr: number, yr: number): void {
  for (let i = 0; i < 16; i++) {
    const x = (Math.random() * 2 - 1) * xr, y = (Math.random() * 2 - 1) * yr;
    if (Math.abs(x) >= 0.56 || Math.abs(y) >= 0.18) { out.x = x; out.y = y; return; }
  }
  out.x = (Math.random() < 0.5 ? -1 : 1) * (0.56 + Math.random() * (xr - 0.56));
  out.y = (Math.random() * 2 - 1) * yr;
}

export function liquidMetal(): ShadertoyScene & { moves: Moves } {
  const u = {
    lmSplashNow: { value: 0 },
    lmThump: { value: 0 },
    lmDrip: { value: 0 },
    lmDripAt: { value: new THREE.Vector2() },
    lmSpin: { value: 0 },
    lmLift: { value: 0 },
    lmSweep: { value: -2 },
    lmRise: { value: 0 },
    lmRainbow: { value: 0 },
    lmCam: { value: new THREE.Vector4(LOOKS[0][0], LOOKS[0][1], LOOKS[0][2], LOOKS[0][3]) },
    lmSplash: { value: new THREE.Vector4(0, 0, 9, 0) },
    lmSplashB: { value: new THREE.Vector4(0, 0, 9, 0) },
    lmCalm: { value: 0 },
    lmFlow: { value: 0 },
    lmFront: { value: new THREE.Vector3(POUR_FULL, 0, 1) },
  };
  let spinTarget = 0;
  let lastT = Infinity;
  let rise = 0;
  let surge = 0;
  let splashMetal = 1; // the metal surely at the last splash's spot on its kick's frame (decided then, kept)
  let thumpDue = NaN;  // the music's beat of a drop whose thump is owed (NaN: none)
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
  const cam = [0, 0, 1 / 0.6, 0];
  const scene = new ShadertoyScene({
    name: 'Liquid Metal',
    kind: 'both',
    bloom: 0.8,
    common: COMMON,
    passes: [
      { id: 'A', glsl: BUF_A, float: 'full', time: 'seconds', channels: { 0: { source: 'A' } } },
      { id: 'image', glsl: IMAGE, time: 'travel', channels: { 0: { source: 'A', filter: 'linear' } } },
    ],
    uniforms: u,
    onFrame: function (f: Frame, kit: ShadertoyScene) {
      const a = f.audio;
      if (!a) return;
      const dt = Math.max(0, Math.min(0.1, f.dt));
      const entered = f.t < lastT;
      lastT = f.t;
      // breakdowns: the studio dims and the camera settles into a wide, calm view from above
      // (the engine's breakdown flag, not its intensity: at a drop the intensity is still rising from the breakdown's,
      // and the drop must open in the groove's light and look, not the calm one; the calm lets go fast)
      const calmTarget = a.breakdown && !a.onDrop ? 1 - Math.min(1, Math.max(0, (a.intensity - 0.3) / 0.4)) : 0;
      const calmRate = calmTarget < u.lmCalm.value ? 5 : 1.5;
      u.lmCalm.value += (calmTarget - u.lmCalm.value) * (entered ? 1 : 1 - Math.exp(-dt * calmRate));
      const look = calmTarget > 0.5 ? BREAK_LOOK : LOOKS[((f.variant % LOOKS.length) + LOOKS.length) % LOOKS.length];
      // the camera glides to this phrase's look (slowly in breakdowns), with a slow drift on top
      const k = entered ? 1 : 1 - Math.exp(-dt * (0.25 + 0.55 * Math.min(1, a.intensity)));
      for (let i = 0; i < 4; i++) cam[i] += (look[i] - cam[i]) * k;
      const t = f.t;
      // its own exit and entrance: the camera rises off the pool as the metal drains and comes down as it pours
      // back (exactly 1 while no move of mine plays)
      const pf = pourFront(f);
      const lift = 1 + POUR_RISE * (pf[0] >= POUR_FULL ? 0 : 1 - pf[0] / (1 + pf[1]));
      u.lmCam.value.set(
        Math.max(0, cam[0] + 0.05 * Math.sin(t * 0.11)),
        cam[1] + 0.06 * Math.sin(t * 0.07),
        cam[2] * (1 + 0.04 * Math.sin(t * 0.09)) * lift,
        cam[3],
      );
      // its own exit and entrance: how far out the metal reaches, as a share of what the camera sees now (set before
      // anything below decides by it)
      const front = u.lmFront.value.set(pf[0], pf[1], seenReach(u.lmCam.value, kit.h > 0 ? kit.w / kit.h : 16 / 9) + POUR_LOBE * 0.95);
      // the kick: a splash somewhere off the letters throws up beads (the last two are tracked). Its strength is
      // decided on the kick's frame by the metal surely at its spot then, and kept: a splash that struck the bare floor
      // never throws a bead or pushes a ring, however the metal comes after (1 while no move of mine plays)
      const sa = u.lmSplash.value, sb = u.lmSplashB.value;
      if (entered) { sa.z = 9; sb.z = 9; splashMetal = pourSureAt(front, sa.x, sa.y); }
      sa.z += dt; sb.z += dt;
      if (a.onKick) {
        sb.copy(sa);
        offLetters(sa, 0.8, 0.55);
        sa.z = 0;
        splashMetal = pourSureAt(front, sa.x, sa.y);
        sa.w = Math.min(1, 0.3 + a.intensity) * splashMetal;
      }
      // the original's kick splash, its strength from the page's kick envelope (in place of the mic's 30-150 Hz band)
      const kx = Math.min(1, Math.max(0, (a.kick - 0.55) / 0.45));
      u.lmSplashNow.value = 0.25 * kx * kx * (3 - 2 * kx) * splashMetal;
      // the letters thump once a bar and jump on every kick; the drop: a big thump. The drop's is owed on the drop's
      // frame and lands inside the drop's beat on the first frame the metal surely covers its ring (on the drop's
      // frame itself while no move of mine plays; on an own drop entrance a few frames into the flood)
      if (entered) thumpDue = NaN;
      if (a.onDrop) thumpDue = a.beatPos;
      let thump = a.onBar ? 0.35 * Math.min(1, a.intensity + 0.2) : 0;
      if (a.beatPos - thumpDue < 1 && pourSureAt(front, 0, THUMP_REACH) >= 0.9) { thump = 1.2; thumpDue = NaN; }
      u.lmThump.value = thump;
      // the letters jump on each kick; at the drop they surge up out of the metal and settle back over seconds
      if (entered) { rise = 0; surge = 0; }
      if (a.onKick) rise = Math.max(rise, 0.006 * Math.min(1, a.intensity + 0.2));
      if (a.onDrop) surge = 0.028;
      rise *= Math.exp(-dt * 7);
      surge *= Math.exp(-dt * 0.9);
      u.lmRise.value = rise + surge;
      // breakdowns: a drip on every other beat, somewhere around the letters, never on them
      u.lmDrip.value = 0;
      // and a big one on every phrase
      const breakdownDrip = a.onBeat && a.breakdown && !a.onDrop && a.intensity < 0.45 && a.beatIndex % 2 === 0;
      if (breakdownDrip || (a.onPhrase && !a.onDrop)) {
        offLetters(u.lmDripAt.value, 0.9, 0.6);
        u.lmDrip.value = a.onPhrase ? 1.4 : 0.7;
      }
      // the lights turn a step on every bar; a light sweeps across the letters through the bar
      if (a.onBar) spinTarget += BAR_TURN * Math.min(1, a.intensity + 0.2);
      u.lmSpin.value += (spinTarget - u.lmSpin.value) * (1 - Math.exp(-dt * 4));
      if (spinTarget > 600) { spinTarget -= 2 * Math.PI * 90; u.lmSpin.value -= 2 * Math.PI * 90; }
      const bp = a.barPhase;
      u.lmSweep.value = -1.4 + 2.8 * (1 - Math.pow(1 - Math.min(1, bp * 1.6), 3));
      u.lmLift.value = 0.25 * a.beat * a.intensity;
      flowStep(f, entered);
      // colour routing: some phrases mix in the original's rainbow film
      const wantRainbow = f.variant % 3 === 2 ? 0.45 : 0;
      u.lmRainbow.value += (wantRainbow - u.lmRainbow.value) * (entered ? 1 : 1 - Math.exp(-dt * 0.5));
    },
  });
  return Object.assign(scene, { moves: MOVES });
}
