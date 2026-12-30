// Black Hole: ported from 'Kerr Newman Black Hole' by baopinsui, shadertoy.com/view/wXdfzj
// (whose header names github.com/baopinshui/NPGS, GPL-3.0).
//
// What is the reference's own code here: its accretion disk (the volume's shape, thickness and inflow
// noise, the Keplerian Doppler and gravitational shift, the blackbody colour, the photon-ring boost and
// the reddening composite: DiskColor and the noise and colour functions it calls), its star field and
// its tone curve. What is not: the reference integrates exact Kerr-Newman geodesics, which costs about
// 0.6 s a frame at 1280x720 on an M2 Max; here every ray is bent by a Schwarzschild hole with the
// photon equation x'' = -1.5 h^2 x / r^5 (units of the horizon radius, h = |x cross x'|), which holds
// 60 frames a second. It runs through the Shadertoy kit as the reference does: Buffer A traces this
// frame's rays (jittered) and blends them with its last frame, Image applies the reference's tone curve.
//
// Added for the show: a story across one track (story.ts names the chapters):
//   intro      a field of stars, a star among them that the camera comes to; it swells, falls in on itself and explodes
//              on a beat; its shell washes over us and leaves a nebula, and in the middle a hole, its first gas round it
//   groove     it feeds: the disk spreads, the hole comes nearer; everything pulses with the kick
//   breakdown  the camera flies down into the disk and floats round the hole, slowly, among clouds, dust and rocks
//   build      round and round, faster: a star comes too close and is torn into a rope of fire that winds round the hole
//              (every second build: another hole spirals in, and the two of them ring through the picture); where the
//              drop's beat is known, the hole takes the light just before it
//   drop       the flash; we are thrown out of the hole's mouth; the jets break out; APHEX stands across the picture
//              for three bars and then the hole takes it
//   peak       the hole at its fullest: jets with a knot on every beat, shafts of light, rocks, a new shot each phrase
//   outro      it has won: the disk shrinks and cools and everything falls in; held as long as the track winds down
// The camera, the beat (the disk's heat, brightness, thickness and spin, the photon ring, a wave each bar), the live
// palette, and the small APHEX: an inscription round a vast sign hanging far behind the hole, which the hole's lens
// wraps round itself. Its own exit and entrance (a change of show): the camera falls into the hole, or comes back out
// of it. What must be sharp (stars, dust, rocks, the big APHEX) is drawn over the trace at the page's full size.

import * as THREE from 'three';
import { Frame, Moves, Scene, U } from '../scene';
import { Chapter, Story } from '../story';
import { stageLights } from '../lights/accents';
import { BlackHoleHint } from './black-hole-hint';
import { ShadertoyScene } from './shadertoy-kit';

const COMMON = String.raw`
uniform vec3 uCamPos, uCamR, uCamU, uCamF;
uniform float uTanH;
uniform float uDiskTime;   // the reference's iBlackHoleTime (horizon radii of light travel), beat-aware
uniform float uBright;     // its iBrightmut
uniform float uThin;       // its iThinRs
uniform float uRingBoost;  // its iPhotonRingBoost
uniform float uDiskArg;    // its DiskArgument (sets the disk's temperature)
uniform float uPeakT;      // its PeakTemperature
uniform float uWave;       // radius of the bar's wave through the disk
uniform float uPalMix;     // how far the disk's blackbody colours lean to the live palette
uniform vec3 uSignC, uSignR, uSignU, uSignN;
uniform float uVeil, uVeilLit;  // the gas before the inscription: how far it is over it, and its light
uniform vec4 uCrown;       // the inscription, in angles seen from the camera: middle radius, half height, half arc, Einstein radius
uniform float uSignDs;     // camera to sign distance
uniform float uSweep;
uniform float uJet;        // the jets' brightness (from the drop on)
uniform float uJetLen;     // how far up the axis they reach (horizon radii)
uniform float uSignGlow;   // the inscription's light
uniform float uLit;        // its own move: 1 while it plays, 0 fallen into the hole (all it draws and Buffer A's history gone)
// ---- the story ----
uniform highp sampler3D uNoise; // 64^3 random values, repeated: every noise below reads it
uniform float uMass;       // the horizon's radius: 0 while there is only the star, 1 once it has collapsed
uniform float uReach;      // how far out the disk has grown (horizon radii)
uniform float uOuter;      // the reference's OuterRadius: the whole disk's size
uniform vec3 uStar;        // the star before the hole: radius (0: none), heat 0..1, how far its surface has turned
uniform vec4 uNova;        // the supernova: its shell's radius, the shell's light, the core's light, how far it has cooled
uniform vec4 uGuest;       // the star that comes too close in the build: where, and its radius (0: none)
uniform vec4 uTwin;        // a second hole on its way in: where, and its horizon's radius (0: none)
uniform float uNebula;     // the light of what the supernova left behind, far out
uniform float uKnots;      // the beat's knots running up the jets
uniform float uBeatAt;     // the music's beat (its fraction is the beat's own)
uniform float uKeep;       // Buffer A's history: how much of the last frame stays (trails)
uniform float uDim;        // everything's light: down to nearly nothing in the breath before the drop

#define kPi 3.1415926535897932
const float iInterRadiusRs = 2.0;
const float iHopper = 0.24;
const float iDarkmut = 0.5;
const float iReddening = 0.3;
const float iSaturation = 0.5;
const float iBlackbodyIntensityExponent = 0.5;
const float iRedShiftColorExponent = 3.0;
const float iRedShiftIntensityExponent = 4.0;
const float iPhotonRingColorTempBoost = 2.0;
const float iInnerCloudFadeRs = 0.5;
const float STEP_SCALE = 4.0;   // the volume's sample spacing against the reference's (cost; Buffer A's blend fills in)
const int MAX_SUB = 6;          // samples of the volume per ray step at most

// ---- the reference's noise and colour functions ----
float RandomStep(vec2 Input, float Seed) {
  return fract(sin(dot(Input + fract(11.4514 * sin(Seed)), vec2(12.9898, 78.233))) * 43758.5453);
}
float CubicInterpolate(float x) { return x * x * (3.0 - 2.0 * x); }
// atan(0, 0) is undefined in GLSL (NaN on some GPUs): give it a direction
float atanSafe(float y, float x) { return atan(y, (x == 0.0 && y == 0.0) ? 1.0 : x); }
float cell(vec3 p) { return 2.0 * textureLod(uNoise, (p + 0.5) / 64.0, 0.0).r - 1.0; }
float PerlinNoise(vec3 Position) {
  vec3 i = floor(Position), f = Position - i;
  return cell(i + f * f * (3.0 - 2.0 * f));
}
// The same, its x wrapped at Period (a whole number of cells round the hole)
float PerlinNoiseRound(vec3 Position, float Period) {
  vec3 i = floor(Position), f = Position - i;
  f = f * f * (3.0 - 2.0 * f);
  if (i.x < Period - 1.0) return cell(i + f);
  return mix(cell(vec3(Period - 1.0, i.yz + f.yz)), cell(vec3(0.0, i.yz + f.yz)), f.x);
}
float fbm(vec3 p) { // -1..1, mostly within a half
  return 0.52 * PerlinNoise(p) + 0.27 * PerlinNoise(p * 2.03 + 17.1) + 0.14 * PerlinNoise(p * 4.1 + 5.3) + 0.07 * PerlinNoise(p * 8.3 + 31.7);
}
float fbm2(vec3 p) { return 0.65 * PerlinNoise(p) + 0.35 * PerlinNoise(p * 2.1 + 11.3); }
float InnerCloudNoise(vec2 PlanarPos, float Radius, float Height, float TimePhase) {
  float Turns = fract((-atanSafe(PlanarPos.y, PlanarPos.x) + (4.0 / 3.0) * TimePhase) / (2.0 * kPi));
  float NoiseAccumulator = 10.0;
  for (int i = 0; i < 4; i++) { // the reference sums 6; the two finest fall under a pixel here
    float Frequency = pow(3.0, float(i));
    float Period = floor(2.0 * kPi * 2.25 * Frequency + 0.5);
    vec3 Position = vec3(Turns * Period, Radius * Frequency, Height * Frequency);
    NoiseAccumulator *= 1.0 + 0.1 * PerlinNoiseRound(Position, Period);
  }
  return log(1.0 + pow(0.1 * NoiseAccumulator, 80.0));
}
float SoftSaturate(float x) { return 1.0 - 1.0 / (max(x, 0.0) + 1.0); }
float GenerateAccretionDiskNoise(vec3 Position, float NoiseStartLevel, float NoiseEndLevel, float ContrastLevel) {
  float NoiseAccumulator = 10.0;
  int iStart = int(floor(NoiseStartLevel));
  int maxIterations = int(ceil(NoiseEndLevel)) - iStart;
  for (int delta = 0; delta < 4; delta++) {
    if (delta >= maxIterations) break;
    float iFloat = float(iStart + delta);
    float w = max(0.0, min(NoiseEndLevel, iFloat + 1.0) - max(NoiseStartLevel, iFloat));
    if (w <= 0.0) continue;
    NoiseAccumulator *= (1.0 + 0.1 * PerlinNoise(pow(3.0, iFloat) * Position) * w);
  }
  return log(1.0 + pow(0.1 * NoiseAccumulator, ContrastLevel));
}
float Vec2ToThetaUnit(float lengthV1, vec2 v1, vec2 v2) {
  float VecDot = dot(v1, v2);
  float VecCross = v1.x * v2.y - v1.y * v2.x;
  float Angle = asin(0.999999 * VecCross / max(lengthV1, 1e-6));
  float Dx = step(0.0, VecDot);
  float Cx = step(0.0, VecCross);
  return mix(mix(-kPi - Angle, kPi - Angle, Cx), Angle, Dx);
}
float Shape(float x, float Alpha, float Beta) {
  float k = pow(Alpha + Beta, Alpha + Beta) / (pow(Alpha, Alpha) * pow(Beta, Beta));
  return k * pow(max(x, 0.0), Alpha) * pow(max(1.0 - x, 0.0), Beta);
}
vec3 KelvinToRgb(float Kelvin) {
  if (Kelvin < 400.01) return vec3(0.0);
  float Teff = (Kelvin - 6500.0) / (6500.0 * Kelvin * 2.2);
  vec3 RgbColor = vec3(exp(2.05539304e4 * Teff), exp(2.63463675e4 * Teff), exp(3.30145739e4 * Teff));
  float BrightnessScale = 1.0 / max(max(1.5 * RgbColor.r, RgbColor.g), RgbColor.b);
  if (Kelvin < 1000.0) BrightnessScale *= (Kelvin - 400.0) / 600.0;
  return RgbColor * BrightnessScale;
}
// The blackbody colour leaned toward the live palette: cool gas to C, warm to B, white hot to A
vec3 DiskRgb(float Kelvin) {
  vec3 bb = KelvinToRgb(Kelvin);
  float t = clamp((log(max(Kelvin, 1.0)) - 7.6) / 2.6, 0.0, 1.0); // 2000 K .. 27000 K
  vec3 pc = t < 0.5 ? mix(aphexColC, aphexColB, t * 2.0) : mix(aphexColB, aphexColA, t * 2.0 - 1.0);
  pc /= max(max(pc.r, pc.g), max(pc.b, 1e-3));
  pc *= max(max(bb.r, bb.g), bb.b) * (0.75 + 0.25 * t);
  return mix(bb, pc, uPalMix);
}
vec4 hash43x(vec3 p) {
  uvec3 x = uvec3(ivec3(p));
  x = 1103515245U * ((x.xyz >> 1U) ^ (x.yzx));
  uint h = 1103515245U * ((x.x ^ x.z) ^ (x.y >> 3U));
  uvec4 rz = uvec4(h, h * 16807U, h * 48271U, h * 69621U);
  return vec4((rz >> 1) & uvec4(0x7fffffffU)) / float(0x7fffffff);
}
vec3 stars(vec3 p) {
  vec3 col = vec3(0); float rad = .087 * iResolution.y; float dens = 0.15; float id = 0.; float z = 1.;
  for (float i = 0.; i < 5.; i++) {
    p *= mat3(0.86564, -0.28535, 0.41140, 0.50033, 0.46255, -0.73193, 0.01856, 0.83942, 0.54317);
    vec3 q = abs(p); vec3 p2 = p / max(q.x, max(q.y, q.z)); p2 *= rad;
    vec3 ip = floor(p2 + 1e-5); vec3 fp = fract(p2 + 1e-5);
    vec4 rand = hash43x(ip * 283.1); vec3 q2 = abs(p2);
    vec3 pl = 1.0 - step(max(q2.x, max(q2.y, q2.z)), q2);
    vec3 pp = fp - ((rand.xyz - 0.5) * .6 + 0.5) * pl;
    float pr = length(ip) - rad;
    if (rand.w > (dens - dens * pr * 0.035)) pp += 1e6;
    float d = dot(pp, pp) / (pow(fract(rand.w * 172.1), 32.) + .25);
    float bri = dot(rand.xyz * (1. - pl), vec3(1));
    id = fract(rand.w * 101.);
    col += bri * z * .00009 / pow(d + 0.025, 3.0) * (mix(vec3(1.0, 0.45, 0.1), vec3(0.75, 0.85, 1.), id) * 0.6 + 0.4);
    rad = floor(rad * 1.08); dens *= 1.45; z *= 0.6; p = p.yxz;
  }
  return col;
}
vec4 ApplyToneMapping(vec4 Result, float shift) {
  float s = Result.r + Result.b + Result.g + 1e-6;
  float BloomMax = max(8.0, shift) + log(max(shift - 8.0 + 1.0, 1.0));
  vec4 Mapped;
  Mapped.r = min(-4.0 * log(1.0 - pow(clamp(Result.r, 0.0, 0.999), 2.2)), BloomMax * 3.0 * Result.r / s);
  Mapped.g = min(-4.0 * log(1.0 - pow(clamp(Result.g, 0.0, 0.999), 2.2)), BloomMax * 3.0 * Result.g / s);
  Mapped.b = min(-4.0 * log(1.0 - pow(clamp(Result.b, 0.0, 0.999), 2.2)), BloomMax * 3.0 * Result.b / s);
  Mapped.a = min(-4.0 * log(1.0 - pow(clamp(Result.a, 0.0, 0.999), 2.2)), 4.0);
  return Mapped;
}
float GetKeplerianAngularVelocity(float Radius) { float s = sqrt(0.5 * Radius); return s / (Radius * Radius); }
float PerlinNoise1D(float Position) {
  float PosInt = floor(Position);
  float PosFloat = fract(Position);
  float v0 = 2.0 * fract(sin(PosInt * 12.9898) * 43758.5453) - 1.0;
  float v1 = 2.0 * fract(sin((PosInt + 1.0) * 12.9898) * 43758.5453) - 1.0;
  return v1 * CubicInterpolate(PosFloat) + v0 * CubicInterpolate(1.0 - PosFloat);
}

// ---- the reference's JetColor (its twisted jet shell at 0.8 c), for a Schwarzschild hole ----
// The reference shows it only above an accretion rate of 1e-2 Eddington; here uJet (the drop and the peak) sets its
// brightness and uJetLen how far it reaches before it fades. Its bright heart is traceHole's (beam).
vec4 JetColor(vec4 BaseColor, vec3 StartPos, vec3 EndPos, vec3 dir, inout float RayMarchPhase) {
  vec4 CurrentResult = BaseColor;
  const float InterRadius = iInterRadiusRs;
  float MaxY = max(abs(StartPos.y), abs(EndPos.y));
  // Past where the jet has faded, on one side of the disk: nothing to sample
  if (StartPos.y * EndPos.y > 0.0 && min(abs(StartPos.y), abs(EndPos.y)) > uJetLen * 2.5) return BaseColor;
  vec2 P0 = StartPos.xz, V = EndPos.xz - P0;
  float LenSq = dot(V, V);
  float tc = LenSq > 1e-8 ? clamp(-dot(P0, V) / LenSq, 0.0, 1.0) : 0.0;
  if (length(P0 + V * tc) > 1.3 * InterRadius + 0.25 * MaxY) return BaseColor; // misses the cone
  float TotalDist = length(EndPos - StartPos);
  float TraveledDist = 0.0;
  for (int it = 0; it < MAX_SUB + 2; it++) {
    if (TraveledDist >= TotalDist) break;
    vec3 CurrentPos = mix(StartPos, EndPos, clamp(TraveledDist / max(1e-9, TotalDist), 0.0, 1.0));
    float DistanceToBlackHole = length(CurrentPos);
    float StepSize = 0.15 * min(1.0 + 0.25 * max(DistanceToBlackHole - 12.0, 0.0), DistanceToBlackHole);
    StepSize = max(max(0.01, StepSize) * STEP_SCALE, TotalDist / float(MAX_SUB));
    float NextTarget = min(TotalDist, TraveledDist + RayMarchPhase * StepSize);
    if (NextTarget >= TotalDist) {
      RayMarchPhase = max(0.0, RayMarchPhase - (TotalDist - TraveledDist) / StepSize);
      break;
    }
    RayMarchPhase = 1.0;
    TraveledDist = NextTarget;
    vec3 SamplePos = mix(StartPos, EndPos, NextTarget / max(1e-9, TotalDist));
    float EmissionTime = uDiskTime;
    float PosR = length(SamplePos);
    float PosY = SamplePos.y;
    float Rho = length(SamplePos.xz);
    float Wid = abs(PosY);
    if (!(Rho < 1.3 * InterRadius + 0.25 * Wid && Rho > 0.7 * InterRadius + 0.15 * Wid && PosR < 30.0 * InterRadius)) continue;
    float InnerTheta = 2.0 * GetKeplerianAngularVelocity(InterRadius) * (EmissionTime - 1.0 / 0.8 * abs(PosY));
    float ShapeVal = 1.0 / max(1e-9, (InterRadius + 0.2 * Wid));
    float Twist = 0.2 * (1.1 - exp(-0.1 * 0.1 * PosY * PosY)) * (PerlinNoise1D(0.35 * (EmissionTime - 1.0 / 0.8 * abs(PosY)) / (1.0 / 0.8)) - 0.5);
    vec2 TwistedPos = SamplePos.xz + Twist * vec2(cos(0.666666 * InnerTheta), -sin(0.666666 * InnerTheta));
    vec4 Col = vec4(1.0, 1.0, 1.0, 0.5) * max(0.0, 1.0 - 2.0 * abs(1.0 - pow(length(TwistedPos) * ShapeVal, 2.0))) * ShapeVal;
    Col *= 1.0 - exp(-PosY / InterRadius * PosY / InterRadius);
    Col *= exp(-0.005 * PosY / InterRadius * PosY / InterRadius);
    float yl = PosY / uJetLen;
    Col *= 0.5 * exp(-yl * yl);
    // A knot leaves the hole on every beat and runs up the jet, and two strands wind round it
    float kn = 0.5 + 0.5 * cos(6.2831853 * (abs(PosY) / 9.0 - uBeatAt));
    kn *= kn;
    float strand = 0.5 + 0.5 * cos(2.0 * atanSafe(SamplePos.z, SamplePos.x) + 0.55 * PosY - 1.7 * EmissionTime);
    Col *= mix(1.0, (0.35 + 2.4 * kn * kn) * (0.4 + 1.2 * strand), uKnots);
    vec4 AccumColor = Col * StepSize;
    // Outflow at 0.8 c along the axis, seen by the ray: its Doppler and gravitational shift
    float E_emit = 1.6666667 * (1.0 + 0.8 * dir.y * sign(PosY)) * inversesqrt(max(0.05, 1.0 - 1.0 / PosR));
    float FreqRatio = 1.0 / max(1e-6, E_emit);
    AccumColor.xyz *= mix(aphexColB, aphexColA, 0.35);
    AccumColor.xyz *= min(pow(FreqRatio, 2.0), 3.0) * uJet * 0.42;
    float transmission = max(0.0, 1.0 - CurrentResult.a);
    float weightG = pow(transmission, 1.0 + iReddening * 2.0);
    CurrentResult.rgb += AccumColor.rgb * vec3(transmission, weightG, pow(transmission, 1.0 + iReddening * 5.0));
  }
  return CurrentResult;
}

// ---- the reference's DiskColor, for a Schwarzschild hole (spin 0, no charge) ----
// StartPos -> EndPos: one step of the bent ray. dir: its direction. Pphi: the photon's angular momentum
// about the spin axis (per unit energy). The volume is sampled every StepSize along the chord.
vec4 DiskColor(vec4 BaseColor, vec3 StartPos, vec3 EndPos, vec3 dir, float Pphi, float ThetaInShell, inout float RayMarchPhase) {
  vec4 CurrentResult = BaseColor;
  const float InterRadius = iInterRadiusRs, Hopper = iHopper;
  float OuterRadius = uOuter, Edge = min(uReach + 1.0, uOuter);
  float Thin = uThin;
  float MaxDiskHalfHeight = Thin + max(0.0, Hopper * Edge) + 2.0;
  if (StartPos.y > MaxDiskHalfHeight && EndPos.y > MaxDiskHalfHeight) return BaseColor;
  if (StartPos.y < -MaxDiskHalfHeight && EndPos.y < -MaxDiskHalfHeight) return BaseColor;
  vec2 P0 = StartPos.xz, V = EndPos.xz - P0;
  float LenSq = dot(V, V);
  float t_closest = LenSq > 1e-8 ? clamp(-dot(P0, V) / LenSq, 0.0, 1.0) : 0.0;
  vec2 ClosestPoint = P0 + V * t_closest;
  if (dot(ClosestPoint, ClosestPoint) > Edge * Edge * 1.21) return BaseColor;
  if (max(length(StartPos), length(EndPos)) < InterRadius * 0.9) return BaseColor;
  float TotalDist = length(EndPos - StartPos);
  float TraveledDist = 0.0;
  for (int it = 0; it < MAX_SUB + 2; it++) {
    if (TraveledDist >= TotalDist || CurrentResult.a > 0.99) break;
    vec3 CurrentPos = mix(StartPos, EndPos, clamp(TraveledDist / max(1e-9, TotalDist), 0.0, 1.0));
    float DistanceToBlackHole = length(CurrentPos);
    float SmallStepBoundary = max(OuterRadius, 12.0);
    float StepSize = 0.15 + 0.25 * min(max(0.0, 0.5 * (0.5 * DistanceToBlackHole / max(10.0, SmallStepBoundary) - 1.0)), 1.0);
    if (DistanceToBlackHole >= 2.0 * SmallStepBoundary) StepSize *= DistanceToBlackHole;
    else if (DistanceToBlackHole >= SmallStepBoundary) StepSize *= ((1.0 + 0.25 * max(DistanceToBlackHole - 12.0, 0.0)) * (2.0 * SmallStepBoundary - DistanceToBlackHole) + DistanceToBlackHole * (DistanceToBlackHole - SmallStepBoundary)) / SmallStepBoundary;
    else StepSize *= min(1.0 + 0.25 * max(DistanceToBlackHole - 12.0, 0.0), DistanceToBlackHole);
    StepSize = max(max(0.01, StepSize) * STEP_SCALE, TotalDist / float(MAX_SUB));
    float NextTarget = min(TotalDist, TraveledDist + RayMarchPhase * StepSize);
    vec3 SamplePos = mix(StartPos, EndPos, clamp(NextTarget / max(1e-9, TotalDist), 0.0, 1.0));
    bool shouldSample = false;
    if (NextTarget < TotalDist) {
      shouldSample = true;
      RayMarchPhase = 1.0;
      TraveledDist = NextTarget;
    } else {
      RayMarchPhase = max(0.0, RayMarchPhase - (TotalDist - TraveledDist) / StepSize);
      TraveledDist = TotalDist;
    }
    if (!shouldSample) continue;

    float PosR = length(SamplePos);
    float PosY = SamplePos.y;
    float SamplePlanarRadius = length(SamplePos.xz);
    float GeometricThin = Thin + max(0.0, (SamplePlanarRadius - 3.0) * Hopper);
    float InterCloudEffectiveRadius = (PosR - InterRadius) / min(OuterRadius - InterRadius, 12.0);
    float InnerCloudBound = max(GeometricThin, Thin) * max(0.0, 1.0 - 5.0 * InterCloudEffectiveRadius * InterCloudEffectiveRadius);
    float UnionBound = max(GeometricThin * 1.5, max(0.0, InnerCloudBound));
    if (!(abs(PosY) < UnionBound && PosR < Edge && PosR > InterRadius)) continue;
    float NoiseLevel = max(0.0, 2.0 - 0.6 * GeometricThin);
    float x = (PosR - InterRadius) / max(1e-6, OuterRadius - InterRadius);
    float a_param = max(1.05, (OuterRadius - InterRadius) / 10.0);
    float EffectiveRadius = (-1.0 + sqrt(max(0.0, 1.0 + 4.0 * a_param * a_param * x - 4.0 * x * a_param))) / (2.0 * a_param - 2.0);
    float DenAndThiFactor = Shape(EffectiveRadius, 0.9, 1.5);
    float ThicknessCap = max(1e-6, GeometricThin * DenAndThiFactor);
    if (!(abs(PosY) < max(ThicknessCap, InnerCloudBound))) continue;
    float EmissionTime = uDiskTime;
    float RotPosR_ForThick = PosR + 0.25 / 3.0 * EmissionTime;
    float lr = -2.0 * log(max(1e-6, PosR));
    float PosLogTheta_ForThick = Vec2ToThetaUnit(SamplePlanarRadius, SamplePos.zx, vec2(cos(lr), sin(lr)));
    float ThickNoise = GenerateAccretionDiskNoise(vec3(1.5 * PosLogTheta_ForThick, RotPosR_ForThick, 0.0), -0.7 + NoiseLevel, 1.3 + NoiseLevel, 80.0);
    float tf = 0.4 + 0.6 * clamp(GeometricThin - 0.5, 0.0, 2.5) / 2.5;
    float PerturbedThickness = max(1e-6, GeometricThin * DenAndThiFactor * (tf + (1.0 - tf) * SoftSaturate(ThickNoise)));
    if (!(abs(PosY) < PerturbedThickness || abs(PosY) < InnerCloudBound)) continue;

    float AngularVelocity = GetKeplerianAngularVelocity(max(InterRadius, PosR));
    float norm_metric = -(1.0 - 1.0 / PosR) + AngularVelocity * AngularVelocity * PosR * PosR;
    float u_t = inversesqrt(max(0.01, -norm_metric));
    float E_emit = u_t * (1.0 - AngularVelocity * Pphi);
    float FreqRatio = 1.0 / max(1e-6, E_emit);
    float DiskTemperature = pow(uDiskArg * pow(1.0 / max(1e-6, PosR), 3.0) * max(1.0 - sqrt(InterRadius / max(1e-6, PosR)), 0.000001), 0.25);
    float VisionTemperature = DiskTemperature * pow(FreqRatio, iRedShiftColorExponent);
    float BrightWithoutRedshift = 0.05 * min(OuterRadius / 1000.0, 1000.0 / OuterRadius) + 0.55 / exp(5.0 * EffectiveRadius) * mix(0.2 + 0.8 * abs(dir.y), 1.0, clamp(GeometricThin - 0.8, 0.2, 1.0));
    BrightWithoutRedshift *= pow(DiskTemperature / uPeakT, iBlackbodyIntensityExponent);
    float RotPosR = RotPosR_ForThick;
    // The disk grows: past its reach there is no gas yet, and its edge is torn into streams that fall in
    float grown = 1.0 - smoothstep(uReach - 3.0, uReach + 1.0, PosR + 2.2 * cell(vec3(2.0 * PosLogTheta_ForThick, 0.35 * RotPosR_ForThick, 7.0)));
    if (grown <= 0.0) continue;
    float Density = DenAndThiFactor * sqrt(grown);
    vec4 SampleColor = vec4(0.0);
    if (abs(PosY) < PerturbedThickness) {
      float SpiralTheta = -16.9705627 / sqrt(max(1e-6, PosR));
      float PosTheta = Vec2ToThetaUnit(SamplePlanarRadius, SamplePos.zx, vec2(cos(-SpiralTheta), sin(-SpiralTheta)));
      float PosLogarithmicTheta = PosLogTheta_ForThick;
      float Levelmut = 0.91 * log(1.0 + (0.06 / 0.91 * max(0.0, min(1000.0, PosR) - 10.0)));
      float Conmut = 80.0 * log(1.0 + (0.1 * 0.06 * max(0.0, min(1000000.0, PosR) - 10.0)));
      float zs = 0.02 * pow(OuterRadius, 0.7);
      SampleColor = vec4(GenerateAccretionDiskNoise(vec3(0.1 * RotPosR, 0.1 * PosY, zs * PosTheta), NoiseLevel + 2.0 - Levelmut, NoiseLevel + 4.0 - Levelmut, 80.0 - Conmut));
      if (PosTheta + kPi < 0.1 * kPi) {
        SampleColor *= (PosTheta + kPi) / (0.1 * kPi);
        SampleColor += (1.0 - ((PosTheta + kPi) / (0.1 * kPi))) * vec4(GenerateAccretionDiskNoise(vec3(0.1 * RotPosR, 0.1 * PosY, zs * (PosTheta + 2.0 * kPi)), NoiseLevel + 2.0 - Levelmut, NoiseLevel + 4.0 - Levelmut, 80.0 - Conmut));
      }
      if (PosR > max(0.15379 * OuterRadius, 0.15379 * 64.0)) {
        float TimeShiftedRadiusTerm = PosR * (4.65114e-6) - 0.1 / 3.0 * EmissionTime;
        float Spir = GenerateAccretionDiskNoise(vec3(0.1 * (TimeShiftedRadiusTerm - 0.08 * OuterRadius * PosLogarithmicTheta), 0.1 * PosY, zs * PosLogarithmicTheta), NoiseLevel + 2.0 - Levelmut, NoiseLevel + 3.0 - Levelmut, 80.0 - Conmut);
        if (PosLogarithmicTheta + kPi < 0.1 * kPi) {
          Spir *= (PosLogarithmicTheta + kPi) / (0.1 * kPi);
          Spir += (1.0 - ((PosLogarithmicTheta + kPi) / (0.1 * kPi))) * GenerateAccretionDiskNoise(vec3(0.1 * (TimeShiftedRadiusTerm - 0.08 * OuterRadius * (PosLogarithmicTheta + 2.0 * kPi)), 0.1 * PosY, zs * (PosLogarithmicTheta + 2.0 * kPi)), NoiseLevel + 2.0 - Levelmut, NoiseLevel + 3.0 - Levelmut, 80.0 - Conmut);
        }
        SampleColor *= mix(1.0, clamp(0.7 * Spir * 1.5 - 0.5, 0.0, 3.0), 0.5 + 0.5 * max(-1.0, 1.0 - exp(-1.5 * 0.1 * (100.0 * PosR / max(OuterRadius, 64.0) - 20.0))));
      }
      float VerticalMixFactor = max(0.0, 1.0 - abs(PosY) / PerturbedThickness);
      Density *= 0.7 * VerticalMixFactor * Density;
      SampleColor.xyz *= Density * 1.4;
      SampleColor.a *= Density * Density / 0.3;
      float RelHeight = clamp(abs(PosY) / PerturbedThickness, 0.0, 1.0);
      SampleColor.xyz *= max(0.0, 0.2 + 2.0 * sqrt(max(0.0, RelHeight * RelHeight + 0.001)));
    }
    float shell = clamp(0.3 * ThetaInShell - 0.1, 0.0, 1.0);
    SampleColor.xyz *= 1.0 + clamp(uRingBoost, 0.0, 10.0) * shell;
    VisionTemperature *= 1.0 + iPhotonRingColorTempBoost * shell;
    if (abs(PosY) < InnerCloudBound) {
      float InnerCloudTimePhase = GetKeplerianAngularVelocity(max(3.0, InterRadius)) * EmissionTime;
      float dy = PosY / (GeometricThin * max(1.0 - 5.0 * InterCloudEffectiveRadius * InterCloudEffectiveRadius, 0.0001));
      float DustIntensity = max(1.0 - dy * dy, 0.0);
      DustIntensity *= smoothstep(0.0, iInnerCloudFadeRs, PosR - InterRadius);
      if (DustIntensity > 0.0) {
        float DustVal = DustIntensity * InnerCloudNoise(SamplePos.zx, PosR, PosY, InnerCloudTimePhase);
        SampleColor += 0.02 * vec4(vec3(DustVal), 0.2 * DustVal) * sqrt(max(0.0, 1.0001 - dir.y * dir.y));
      }
    }
    // The bar's wave: a ring of extra heat rolling out through the disk
    float wd = (PosR - uWave) * 0.9;
    float wave = exp(-wd * wd) * aphexInt;
    VisionTemperature *= 1.0 + 0.35 * wave;
    SampleColor.xyz *= (1.0 + 1.5 * wave) * BrightWithoutRedshift * DiskRgb(VisionTemperature);
    SampleColor.xyz *= min(pow(FreqRatio, iRedShiftIntensityExponent), 1.0);
    SampleColor.xyz *= min(1.0, 1.3 * (OuterRadius - PosR) / (OuterRadius - InterRadius));
    SampleColor *= grown;
    SampleColor.a *= 0.125;
    float DilutionOuterRadius = mix(min(OuterRadius, 25.0), OuterRadius, smoothstep(6.0, max(0.05 * OuterRadius, 12.0), PosR));
    vec4 BoostFactor = max(vec4(5.0 / (max(Thin, 0.2) + Hopper * 0.5 * DilutionOuterRadius)),
      mix(vec4(100.0 / DilutionOuterRadius), vec4(vec3(0.3 + 0.7 * 100.0 / DilutionOuterRadius), 1.0), exp(-pow(20.0 * PosR / DilutionOuterRadius, 2.0))));
    SampleColor *= BoostFactor;
    float InnerBrightenFac = 3.0;
    float InnerBrightenRatio = 1.0 - clamp(6.0 * (PosR - InterRadius) / (OuterRadius - InterRadius), 0.0, 1.0);
    InnerBrightenRatio *= InnerBrightenRatio;
    SampleColor.xyz *= mix(1.0, max(1.0, abs(dir.y) / 0.2), clamp(0.3 - 0.6 * (PerturbedThickness / max(1e-6, Density) - 1.0), 0.0, 0.3));
    SampleColor.xyz *= 1.0 + 1.2 * max(0.0, max(0.0, min(1.0, 3.0 - 2.0 * Thin)) * min(0.5, 1.0 - 5.0 * Hopper));
    SampleColor.xyz *= uBright * (1.0 + InnerBrightenFac * InnerBrightenRatio);
    SampleColor.a *= iDarkmut * (1.0 + (1.0 + InnerBrightenFac) * InnerBrightenRatio);
    if (E_emit < 0.0) SampleColor = vec4(0.0);
    vec4 StepColor = SampleColor * StepSize;
    float transmission = max(0.0, 1.0 - CurrentResult.a);
    float weightR = transmission;
    float weightG = pow(transmission, 1.0 + iReddening * 2.0);
    float weightB = pow(transmission, 1.0 + iReddening * 5.0);
    float Sum_rgb = (StepColor.r + StepColor.g + StepColor.b) * weightG;
    float Denominator = StepColor.r * weightR + StepColor.g * weightG + StepColor.b * weightB;
    if (Denominator > 0.000001) {
      float r001 = Sum_rgb * StepColor.r * weightR / Denominator;
      float g001 = Sum_rgb * StepColor.g * weightG / Denominator;
      float b001 = Sum_rgb * StepColor.b * weightB / Denominator;
      r001 *= pow(3.0 * r001 / max(r001 + g001 + b001, 1e-9), iSaturation);
      g001 *= pow(3.0 * g001 / max(r001 + g001 + b001, 1e-9), iSaturation);
      b001 *= pow(3.0 * b001 / max(r001 + g001 + b001, 1e-9), iSaturation);
      CurrentResult.rgb += vec3(r001, g001, b001);
    }
    // Clamped: our samples are four times the reference's, so one can carry more than the opacity left
    CurrentResult.a = min(1.0, CurrentResult.a + StepColor.a * (1.0 - CurrentResult.a));
  }
  return CurrentResult;
}

// ---- the Aphex inscription (ours) ----
float sdLogo(vec2 p) {
  vec2 b = vec2(1.0, 0.25);
  vec2 q = clamp(p, -b, b);
  return (textureLod(aphexSdfTex, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5), 0.0).r - 0.5) * 0.25 + length(p - q);
}
// q: where the ray meets the sign's plane, in world units from the point straight behind the hole.
// The letters are laid out round the hole in the angles the camera would see them at after the hole's
// lens (a point lens: theta = (beta + sqrt(beta^2 + 4 thetaE^2)) / 2), so the lens wraps them round
// the Einstein ring whole instead of tearing them.
vec2 crownSpace(vec2 q) {
  float beta = length(q) / uSignDs;
  float theta = 0.5 * (beta + sqrt(beta * beta + 4.0 * uCrown.w * uCrown.w));
  float phi = atanSafe(q.x, q.y);
  return vec2(phi / uCrown.z, (theta - uCrown.x) / uCrown.y * 0.25);
}
vec4 inscription(vec2 lp, float lod) {
  if (abs(lp.x) > 1.3 || abs(lp.y) > 0.6) return vec4(0.0);
  vec2 uv = vec2(lp.x * 0.5 + 0.5, lp.y * 2.0 + 0.5);
  vec2 L = (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) ? vec2(0.0) : textureLod(aphexLogoTex, uv, lod).rg;
  float sd = sdLogo(lp);
  float rim = exp(-abs(sd) * 110.0);
  float inner = 1.0 - smoothstep(-0.03, 0.0, sd);
  float scan = 1.0 - 0.15 * smoothstep(0.6, 0.95, uCrown.z) * (1.0 - sin(lp.y * 260.0));
  float sx = (lp.x - uSweep) * 4.0;
  float sweep = exp(-sx * sx);
  vec3 fill = mix(aphexColB, aphexColA, 0.3 + 0.4 * inner + 0.2 * sin(lp.x * 2.5 + iTime * 0.2));
  vec3 c = fill * L.x * (0.3 + 0.12 * inner) * scan;
  c += mix(aphexColA, vec3(1.0), 0.3) * rim * (0.5 + 0.2 * aphexBeat + 0.1 * aphexKick);
  c += mix(aphexColB, aphexColA, 0.5) * L.y * 0.07;
  c += aphexColA * sweep * (L.x * 0.22 + rim * 0.4) * (0.4 + 0.6 * aphexInt);
  return vec4(c, L.x);
}

// ---- the beginning of the story (ours) ----
// The star the hole was: ro + rd its ray (straight: it bends no light yet). rgb its light, a: its body.
vec4 starBody(vec3 ro, vec3 rd) {
  float R = uStar.x, heat = uStar.y;
  float b = dot(ro, rd);
  if (b > 0.0) return vec4(0.0);
  vec3 cp = ro - rd * b;
  float q = length(cp), x = q / R;
  float aa = -b * uTanH * 2.0 / iResolution.y;
  float body = 1.0 - smoothstep(R - aa, R + aa, q);
  vec3 col = vec3(0.0);
  if (body > 0.0) {
    float h = sqrt(max(0.0, R * R - q * q));
    vec3 n = (cp - rd * h) / R;
    float c = cos(uStar.z), s = sin(uStar.z);
    n = vec3(c * n.x + s * n.z, n.y, c * n.z - s * n.x);
    float w = fbm2(n * 2.0 + vec3(0.0, iTime * 0.10, 0.0));
    float g = fbm(n * 6.0 + w * 2.4 + vec3(iTime * 0.16));
    float fine = PerlinNoise(n * 27.0 + w * 5.0 + iTime * 0.5);
    float net = 1.0 - min(1.0, abs(g + 0.10 * fine) * 4.2);     // the bright lanes between its cells
    float dark = smoothstep(0.10, 0.42, fbm2(n * 1.7 + 9.0 + iTime * 0.05)); // its spots
    float mu = h / R;
    float l = clamp(0.46 + 0.55 * g + 0.10 * fine + 0.34 * net * net + 0.35 * heat - 0.24 * dark * (1.0 - heat), 0.10, 1.0);
    l *= mix(0.45, 1.0, pow(mu, 0.6));
    vec3 k = l < 0.5 ? mix(aphexColC * 0.55, aphexColB, l * 2.0) : mix(aphexColB, aphexColA, l * 2.0 - 1.0);
    col = k * (0.20 + 0.55 * l + 0.45 * heat * l);
  }
  // Its corona: streamers that blow outward, and a wide glow
  vec3 cd = cp / max(q, 1e-4);
  float o = max(x - 1.0, 0.0);
  float st = 0.5 + 0.9 * fbm(cd * 3.2 + vec3(0.0, 0.0, iTime * 0.12) + cd * (o * 1.4 - iTime * 0.35));
  float loops = fbm(cd * 9.0 + vec3(o * 7.0 - iTime * 0.5));
  float cor = exp(-o * mix(5.5, 2.2, heat)) * max(st, 0.0) * (0.55 + 0.6 * heat);
  cor += exp(-o * 16.0) * smoothstep(0.05, 0.5, loops) * 0.8;      // prominences, close to the limb
  col += (1.0 - body) * (mix(aphexColB, aphexColA, 0.25 + 0.6 * heat) * cor * 0.50 + aphexColB * (0.11 + 0.1 * heat) / (1.0 + 2.0 * o * o));
  return vec4(col, body);
}
// The guest, where the ray's step pos to np passes it closest: its body hides what lies behind, its glow does not
vec4 guest(vec3 pos, vec3 np) {
  vec3 ab = np - pos;
  float t = dot(uGuest.xyz - pos, ab) / max(dot(ab, ab), 1e-9);
  if (t < 0.0 || t >= 1.0) return vec4(0.0);
  vec3 q = (pos + ab * t - uGuest.xyz) / uGuest.w;
  float l = length(q);
  if (l > 6.0) return vec4(0.0);
  float mu = sqrt(max(0.0, 1.0 - l * l)), g = fbm2((q - normalize(ab) * mu) * 2.6 + iTime * 0.4);
  float body = 1.0 - smoothstep(0.94, 1.0, l), o = max(l - 1.0, 0.0);
  vec3 c = mix(aphexColB, aphexColA, clamp(0.25 + 0.5 * mu + 0.8 * g, 0.0, 1.0)) * (0.45 + 0.35 * mu + 0.3 * g) * body;
  c += (1.0 - body) * mix(aphexColB, aphexColA, 0.35) * 0.55 * exp(-1.3 * o) * smoothstep(5.0, 2.0, o);
  return vec4(c, body);
}
// The supernova's shell round the origin: torn filaments that fly apart (the pattern grows with the shell). p: a point
// on the ray, ds: the length of the step it stands for.
vec4 shell(vec3 p, float ds) {
  float s = length(p) / uNova.x;
  if (s > 1.2 || s < 0.3) return vec4(0.0);
  vec3 q = p / uNova.x;
  float w = fbm2(q * 2.3 + 3.0);
  float f1 = 1.0 - min(1.0, abs(fbm2(q * 4.2 + w * 1.6)) * 3.2);
  float f2 = 1.0 - min(1.0, abs(PerlinNoise(q * 13.0 + w * 3.0)) * 1.8);
  float wall = smoothstep(0.35, 0.93, s + 0.22 * w) * (1.0 - smoothstep(1.0, 1.12, s + 0.22 * w));
  float d = wall * (0.03 + 2.0 * f1 * f1 * f1 * f1 * (0.30 + 0.70 * f2) + 0.10 * f2 * f2 * f2);
  vec3 hot = mix(aphexColA, vec3(1.0), 0.35), c = mix(mix(aphexColB, hot, f1 * f1), aphexColC * 1.4, clamp(uNova.w * (1.25 - f1) + 0.6 * (1.0 - s), 0.0, 1.0));
  return vec4(c * d, 0.5 * d) * (ds / uNova.x);
}
// What it left behind, far out: lit gas and dark lanes, seen in the direction the bent ray leaves in, so the hole's
// lens wraps it round itself. a: how much of the stars behind it hides.
vec4 nebula(vec3 d) {
  vec3 q = d * 1.55 + vec3(3.1, 7.4, 1.3);
  float w1 = fbm2(q * 1.2), w2 = fbm2(q * 1.4 + 23.0);
  vec3 p = q + 0.85 * vec3(w1, w2, w1 - w2);
  float body = smoothstep(-0.05, 0.60, fbm2(p * 0.95 + 4.0));
  float n = fbm(p * 2.4), n2 = fbm2(p * 7.0 + w1 * 2.0);
  float fil = 1.0 - min(1.0, abs(n) * 5.0), thread = 1.0 - min(1.0, abs(n2) * 4.0);
  float lane = smoothstep(-0.05, 0.38, fbm(p * 3.1 + 40.0));
  fil *= fil * fil; thread *= thread * thread;
  vec3 c = aphexColC * (0.075 + 0.05 * n2) * body + mix(aphexColC, aphexColB, 0.55) * body * (0.05 + 0.17 * fil + 0.09 * thread * (0.4 + fil))
    + aphexColA * 0.15 * body * fil * (0.25 + thread);
  return vec4(c * (1.0 - 0.85 * lane), clamp(body * (0.15 + 0.6 * lane), 0.0, 1.0));
}

// One ray from the camera through pixel fragCoord: what the reference's Buffer A holds before its blend. a: how much
// of what lies far behind this pixel is hidden (the hole's shadow, the gas): the points and rocks read it.
vec4 traceHole(vec2 fragCoord, float seed) {
  vec2 p = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
  vec3 rd = normalize(uCamF + (p.x * uCamR + p.y * uCamU) * (2.0 * uTanH));
  vec3 pos = uCamPos, vel = rd;
  vec3 hv = cross(pos, vel);
  float h2 = dot(hv, hv);
  // The photon runs back along the ray: its angular momentum about the spin axis
  float Pphi = -hv.y;
  float bend = 1.5 * h2 * uMass;
  vec4 Result = vec4(0.0);
  float RayMarchPhase = RandomStep(fragCoord / iResolution.xy, seed);
  float JetPhase = RayMarchPhase, ShellPhase = RayMarchPhase;
  float ThetaInShell = 0.0;
  bool captured = false;
  bool blind = false; // it ended in thick gas on its way in: straight on from there lies the hole, not the letters
  bool signDone = false;
  bool gas = uReach > iInterRadiusRs, blown = uNova.y > 0.002;
  vec2 slp = vec2(9.0);
  float sA = 0.0;
  vec2 beam = vec2(0.0);
  float r = length(pos);
  if (uMass > 0.0) for (int i = 0; i < 150; i++) {
    float dt = r * mix(0.05, 0.12, smoothstep(3.0, 18.0, r));
    if (uTwin.w > 0.01) { // it bends the ray as the first one does, in shorter steps near it
      vec3 tp = pos - uTwin.xyz;
      float tr = length(tp);
      dt = min(dt, max(0.30 * uTwin.w, 0.28 * tr));
      vec3 th = cross(tp, vel);
      float t2 = max(tr, 0.6 * uTwin.w);
      vel -= tp * (1.5 * dot(th, th) * uTwin.w / (t2 * t2 * t2 * t2 * t2) * dt);
    }
    float r2 = r * r;
    vec3 vh = vel - pos * (bend / (r2 * r2 * r) * (0.5 * dt));
    vec3 np = pos + vh * dt;
    float nr = length(np);
    float n2 = nr * nr;
    vel = vh - np * (bend / (n2 * n2 * nr) * (0.5 * dt));
    if (nr < 1.6 * uMass) {
      float drdl = (nr - r) / max(dt, 1e-9);
      ThetaInShell += dt / (0.5 * (r + nr)) / (1.0 + 1000.0 * drdl * drdl);
    }
    if (gas) Result = DiskColor(Result, pos, np, normalize(vel), Pphi, ThetaInShell, RayMarchPhase);
    if (uJet > 0.002) Result = JetColor(Result, pos, np, normalize(vel), JetPhase);
    if (blown) {
      vec4 e = shell(mix(pos, np, ShellPhase), dt) * uNova.y;
      Result.rgb += e.rgb * (1.0 - Result.a);
      Result.a = min(1.0, Result.a + e.a * (1.0 - Result.a));
    }
    if (uTwin.w > 0.01) { // its shadow, the ring of light round it, and its own thin disk
      const vec3 tn = vec3(0.38, 0.88, 0.28);
      float a0 = dot(pos - uTwin.xyz, tn), a1 = dot(np - uTwin.xyz, tn);
      if (a0 * a1 < 0.0) {
        vec3 q = (mix(pos, np, a0 / (a0 - a1)) - uTwin.xyz) / uTwin.w;
        float l = length(q);
        if (l > 1.8 && l < 7.0) {
          float w = 0.5 + 0.5 * PerlinNoise(vec3(l * 2.2, 3.0 * atanSafe(q.z, q.x) + 0.5 * uDiskTime, 4.0));
          Result.rgb += mix(aphexColB, aphexColA, exp(-0.6 * (l - 1.8))) * exp(-0.55 * (l - 1.8)) * smoothstep(1.8, 2.3, l) * (0.15 + 0.85 * w)
            * pow(max(0.05, 1.0 - 0.7 * dot(q, uCamR) / l), 2.0) * 0.55 * (1.0 - Result.a);
        }
      }
      vec3 ab = np - pos;
      float t = dot(uTwin.xyz - pos, ab) / max(dot(ab, ab), 1e-9);
      if (t >= 0.0 && t < 1.0) {
        vec3 q = (pos + ab * t - uTwin.xyz) / uTwin.w;
        float l = length(q);
        if (l < 1.05) { captured = true; r = 0.0; break; }
        float ring = (l - 1.5) * 3.8, o = l - 1.0, side = 1.0 - 0.9 * dot(q, uCamR) / l; // brighter where its gas comes toward us
        Result.rgb += (mix(aphexColA, vec3(1.0), 0.4) * exp(-ring * ring) * 0.20 + aphexColB * 0.10 * exp(-0.7 * o)) * side * (1.0 - Result.a) * smoothstep(9.0, 5.0, l);
      }
    }
    if (uGuest.w > 0.01) {
      vec4 e = guest(pos, np);
      Result.rgb += e.rgb * (1.0 - Result.a);
      Result.a = max(Result.a, e.a);
    }
    if (uJet > 0.002) { // the jets' hearts: the closest this ray comes to the axis, a thin beam with a knot on every beat
      vec2 P0 = pos.xz, V = np.xz - P0;
      float tc = clamp(-dot(P0, V) / max(dot(V, V), 1e-8), 0.0, 1.0);
      float y = abs(mix(pos.y, np.y, tc)), q = length(P0 + V * tc) / (0.13 + 0.020 * y);
      if (q < 6.0 && y > 1.0) {
        float kn = 0.5 + 0.5 * cos(6.2831853 * (y / 9.0 - uBeatAt));
        float along = smoothstep(1.0, 3.0, y) * exp(-y * y / (uJetLen * uJetLen * 1.3)) * mix(1.0, 0.30 + 1.5 * kn * kn * kn, uKnots) * (1.0 - Result.a);
        beam = max(beam, vec2(exp(-q * q), exp(-0.35 * q * q)) * along);
      }
    }
    if (!signDone) {
      float s0 = dot(pos - uSignC, uSignN), s1 = dot(np - uSignC, uSignN);
      if (s0 * s1 < 0.0) {
        vec3 hp = mix(pos, np, s0 / (s0 - s1));
        slp = crownSpace(vec2(dot(hp - uSignC, uSignR), dot(hp - uSignC, uSignU)));
        sA = Result.a;
        signDone = true;
      }
    }
    pos = np;
    r = nr;
    if (r < uMass) { captured = true; break; }
    if (r > 48.0 && dot(pos, vel) > 0.0) break;
    if (Result.a > 0.99) { blind = dot(pos, vel) < 0.0; break; }
  }
  if (r < 1.6 * uMass) captured = true;
  vec3 d = normalize(vel);
  if (!signDone && !captured && !blind) {
    float s0 = dot(pos - uSignC, uSignN), dn = dot(d, uSignN);
    if (s0 * dn < 0.0) {
      vec3 hp = pos - d * (s0 / dn);
      slp = crownSpace(vec2(dot(hp - uSignC, uSignR), dot(hp - uSignC, uSignU)));
      sA = Result.a;
      signDone = true;
    }
  }
  vec2 lx = dFdx(slp), ly = dFdy(slp);
  float lod = clamp(log2(max(length(lx), length(ly)) * 1024.0 + 1e-6), 0.0, 5.0);
  vec4 FinalColor = Result;
  float cover = captured ? 1.0 : Result.a;
  if (signDone && uSignGlow > 0.0) {
    vec4 s = inscription(slp, lod) * uSignGlow;
    if (uVeil > 0.0) { // a cloud of the disk's gas drifts over the letters, from their one end to the other, and off them again
      vec3 q = vec3(slp * vec2(1.6, 4.2) + vec2(iTime * 0.05, 0.0), iTime * 0.04);
      float w = fbm2(q), n = fbm(q * 2.3 + w * 1.4);
      float front = uVeil * 5.4 - 2.7 - 0.9 * slp.x - 1.6 * w - 0.7 * n;   // (its edge is torn: tongues of it go ahead)
      float thick = smoothstep(-0.45, 0.45, front) * exp(-pow(abs(slp.x) / 1.5, 4.0) - pow(abs(slp.y) / 0.55, 4.0));
      float lane = 1.0 - min(1.0, abs(n) * 3.4);
      s.rgb *= 1.0 - thick;
      s.a *= 1.0 - thick;
      vec3 g = mix(aphexColC * 0.5, mix(aphexColB, aphexColA, 0.25), clamp(0.35 + 0.9 * w, 0.0, 1.0)) * (0.07 + 0.26 * lane * lane + 0.12 * max(w, 0.0));
      g += mix(aphexColB, aphexColA, 0.3) * 0.30 * exp(-front * front * 3.0) * (0.35 + 0.65 * lane);   // where it comes in, the letters' own light is on it
      s += vec4(g * uVeilLit, 0.85) * thick;
    }
    FinalColor.rgb += s.rgb * (1.0 - 0.8 * sA); // it glows through the disk's thin outer haze
    FinalColor.a += s.a * (1.0 - FinalColor.a) * 0.9;
  }
  if (!captured) {
    vec4 neb = nebula(d);
    // (the reference's star field, faint: the bright stars are drawn sharp over the trace)
    vec3 far = stars(d) * 0.12 * (1.0 - neb.a * min(1.0, uNebula)) + neb.rgb * uNebula;
    float invA = max(0.0, 1.0 - FinalColor.a);
    if (uStar.x > 0.0) {
      vec4 st = starBody(uCamPos, rd);
      far = mix(far, vec3(0.0), st.a) + st.rgb;
      cover = max(cover, st.a);
    }
    FinalColor.rgb += far * vec3(invA, pow(invA, 1.6), pow(invA, 2.5));
  }
  FinalColor.rgb += (mix(aphexColA, vec3(1.0), 0.4) * beam.x * 0.62 + aphexColB * beam.y * 0.34) * min(uJet, 1.6);
  if (uNova.z > 0.0) { // the core, in the moment it bursts
    vec3 cp = uCamPos - rd * dot(uCamPos, rd);
    float q = dot(cp, cp);
    FinalColor.rgb += mix(aphexColA, vec3(1.0), 0.5) * uNova.z * (1.2 / (1.0 + 0.6 * q) + 0.16 / (1.0 + 0.02 * q));
  }
  // its own move: everything traced (the disk, the jets, APHEX, the stars) goes out as it falls in
  return vec4(ApplyToneMapping(vec4(FinalColor.rgb, 1.0) * uLit * uDim, 1.0).rgb, clamp(cover, 0.0, 1.0));
}
`;

// Buffer A, as the reference's: this frame's rays, jittered inside the pixel, blended with the last frame
const BUF_A = String.raw`
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 uv = fragCoord / iResolution.xy;
  vec2 jitter = vec2(RandomStep(uv, fract(iTime + 0.5)), RandomStep(uv, fract(iTime))) - 0.5;
  vec4 c = traceHole(fragCoord + jitter, fract(iTime * 0.37));
  vec4 prev = texelFetch(iChannel0, ivec2(fragCoord), 0);
  if (iFrame == 0) prev = c;
  // The blend keeps half of every value for ever after, so what goes in is bounded. (NaN is kept out at its
  // sources in traceHole, not by an isnan test: on Metal those fire on values the maths has already clamped.)
  // Its own move takes the history with the light: none is kept once it has fallen in, so a picture from before it
  // went unseen (the same instance brought back with no enter()) never shows through its black.
  fragColor = clamp(mix(prev, c, 1.0 - uKeep * uLit), 0.0, 64.0);
}`;

// Image, as the reference's: its tone curve (its warm/cool channel split is left to the live palette)
const IMAGE = String.raw`
uniform vec2 uHoleAt;      // where the hole stands in the picture (0..1)
uniform vec3 uRipple, uRipple2; // a wave through the picture: its radius, its width (picture heights), its push
uniform float uShafts;
uniform vec2 uShake;       // the whole picture's shake (picture heights)
uniform vec2 uChirp;       // the waves of two holes going round each other: how strong, and their turn
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 asp = vec2(iResolution.x / iResolution.y, 1.0), uv = fragCoord / iResolution.xy - uShake / asp;
  vec2 c = (uv - uHoleAt) * asp;
  float l = max(length(c), 1e-4);
  // The hole rings: waves run out from it through the picture (the drop's, and a bar's in the peak)
  float w1 = (l - uRipple.x) / uRipple.y, w2 = (l - uRipple2.x) / uRipple2.y;
  float push = uRipple.z * w1 * exp(-w1 * w1) + uRipple2.z * w2 * exp(-w2 * w2);
  if (uChirp.x > 0.0) push += uChirp.x * sin(l * 30.0 - 2.0 * atanSafe(c.y, c.x) - uChirp.y) * smoothstep(0.06, 0.30, l);
  vec2 at = uv - c / l * push / asp;
  vec3 color = texture(iChannel0, at).rgb;
  color *= 1.0 + 6.0 * abs(push);
  if (uShafts > 0.002) { // its light comes toward the camera in shafts
    vec2 st = (uHoleAt - at) * (0.55 / 14.0);
    vec2 q = at + st * RandomStep(uv, fract(iTime * 0.71));
    vec3 sum = vec3(0.0);
    float k = 1.0;
    for (int i = 0; i < 14; i++) {
      vec3 v = texture(iChannel0, q).rgb;
      sum += max(v - 0.55, 0.0) * k;
      q += st;
      k *= 0.9;
    }
    color += min(sum / 9.0, vec3(4.0)) * uShafts;
  }
  color = pow(color, vec3(1.5));
  color = color / (1.0 + color);
  color = pow(color, vec3(1.0 / 1.5));
  color = color * color * (3.0 - 2.0 * color);
  color = pow(color, vec3(1.2));
  color = clamp(color * 1.01, 0.0, 1.0);
  color = pow(color, vec3(0.7 / 2.2));
  fragColor = vec4(color, 1.0);
}`;

/**
 * How far the disk lies between an eye and a point, by their heights over it: 1 on the other side. An eye that goes
 * through the disk (the breakdown's way) is in the gas for a moment, and the points change sides as it does.
 * Floats only: the test runs this very text.
 */
export const ACROSS = String.raw`float across(float eye, float y) { return smoothstep(-0.3, 0.3, y > 0.0 ? -eye : eye); }`;

// ---- Over the trace, at the page's full size: what must be sharp ----
// The bright stars, the dust that rides the disk, the sparks of the two explosions, the star that is torn apart in the
// build, the rocks and the big APHEX are drawn over the traced picture as meshes, through the same camera and a point
// lens in place of the traced one. Points are drawn as streaks: from where the camera saw them a frame ago to now.
const SEE = String.raw`
uniform vec3 uCamPos, uCamR, uCamU, uCamF, uOldPos, uOldR, uOldU, uOldF;
uniform float uTanH, uOldTanH, uMass, uLit, uDim, uShutter;
uniform vec4 uTwin;
uniform vec2 uRes, uShake;
uniform vec3 uColA, uColB, uColC;
#define TAU 6.2831853
// Where the hole's lens shows a point from cam, as a point on the straight line there; hid: 1 behind the shadow
vec3 bent(vec3 w, vec3 cam, out float hid) {
  hid = 0.0;
  float far = length(cam);
  vec3 n = -cam / far, v = w - cam;
  float z = dot(v, n), past = z - far;
  if (past <= 0.0 || uMass <= 0.0) return w;
  vec3 perp = v - n * z;
  float beta = length(perp) / z, e = 2.0 * uMass * past / (far * z);
  float th = 0.5 * (beta + sqrt(beta * beta + 4.0 * e));
  hid = 1.0 - smoothstep(2.4, 2.8, th * far / uMass);
  return cam + n * z + perp * (th / max(beta, 1e-5));
}
// In the picture: x, y in picture heights from its middle, z the distance along the view
vec3 seen(vec3 w, vec3 pos, vec3 R, vec3 U, vec3 F, float tanH) {
  vec3 v = w - pos;
  float z = dot(v, F);
  return vec3(vec2(dot(v, R), dot(v, U)) / (2.0 * tanH * max(z, 1e-3)) + uShake, z);
}
float depthOf(float z) { return 1.0 - 0.2 / max(z, 0.1); }
${ACROSS}
// 1 when the gas or the hole may stand between the camera and the point (then the trace's coverage hides it)
float behind(vec3 w) {
  float past = smoothstep(-1.0, 3.0, dot(w - uCamPos, -normalize(uCamPos)) - length(uCamPos));
  if (uTwin.w > 0.01) { // or the second hole
    vec3 v = w - uCamPos, n = uTwin.xyz - uCamPos;
    float t = dot(v, n) / dot(n, n);
    if (t > 1.0 && length(v / t - n) < 2.0 * uTwin.w) past = 1.0;
  }
  return max(past, across(uCamPos.y, w.y));
}
float keplerian(float r) { return 0.70710678 / (r * sqrt(r)); } // the disk's own speed (its angle runs down)
`;
const STREAK_VS = String.raw`
attribute vec4 seed;
varying vec4 vQ;
varying vec3 vCol;
varying float vBehind;
void streak(vec3 now, vec3 old, float size, vec3 light, float under) {
  gl_Position = vec4(3.0, 3.0, 3.0, 1.0); vQ = vec4(0.0, 0.0, 1.0, 0.0); vCol = vec3(0.0); vBehind = 0.0;
  float hid, hidOld, asp = uRes.x / uRes.y;
  vec3 a = seen(bent(now, uCamPos, hid), uCamPos, uCamR, uCamU, uCamF, uTanH);
  vec3 b = seen(bent(old, uOldPos, hidOld), uOldPos, uOldR, uOldU, uOldF, uOldTanH);
  if (a.z < 0.15 || b.z < 0.15 || hid > 0.99) return;
  if (abs(a.x) > 0.5 * asp + 0.4 || abs(a.y) > 0.9) return;
  vec2 d = (a.xy - b.xy) * uShutter;
  float L = length(d);
  vec2 dir = L > 1e-6 ? d / L : vec2(1.0, 0.0);
  L = min(L, 0.45);
  float real = size / (2.0 * uTanH * a.z), s = clamp(real, 0.8 / uRes.y, 0.05);
  float k = min(1.0, real * real / (s * s)) * smoothstep(0.15, 0.7, a.z) / (1.0 + 900.0 * s * s);
  k /= 1.0 + 0.35 * L / s; // its light spread along its trail
  vec2 q = position.xy * vec2(0.5 * L + 2.0 * s, 2.0 * s);
  vec2 p = a.xy - dir * (0.5 * L) + dir * q.x + vec2(-dir.y, dir.x) * q.y;
  vQ = vec4(q, s, 0.5 * L);
  vCol = light * (k * (1.0 - hid) * uLit * uDim);
  vBehind = under;
  gl_Position = vec4(p.x * 2.0 / asp, p.y * 2.0, depthOf(a.z), 1.0);
}
vec3 heatCol(float t) { return t < 0.5 ? mix(uColC, uColB, t * 2.0) : mix(uColB, mix(uColA, vec3(1.0), 0.3), t * 2.0 - 1.0); }
`;
/** The trace's coverage under a pixel of the page: the picture is shown shaken by uShake (IMAGE). */
const COVER = String.raw`
uniform sampler2D uTrace;
float cover() { return texture2D(uTrace, gl_FragCoord.xy / uRes - uShake / vec2(uRes.x / uRes.y, 1.0)).a; }
`;
const STREAK_FS = 'uniform vec2 uRes, uShake;' + COVER + String.raw`
varying vec4 vQ;
varying vec3 vCol;
varying float vBehind;
void main() {
  float d = length(vec2(max(abs(vQ.x) - vQ.w, 0.0), vQ.y)) / vQ.z;
  float hidden = vBehind > 0.0 ? cover() * vBehind : 0.0;
  float tail = mix(1.0, clamp(0.5 + 0.5 * vQ.x / (vQ.w + vQ.z), 0.0, 1.0), clamp(vQ.w / vQ.z - 0.5, 0.0, 1.0)); // brightest where it is now
  gl_FragColor = vec4(vCol * exp(-1.8 * d * d) * (0.12 + 0.88 * tail * tail) * (1.0 - hidden), 1.0);
}`;
const STARS_VS = String.raw`
uniform vec2 uStarsLit; // their light, how much they flicker
uniform float uTime;
void main() {
  float a = fract(seed.w * 91.7), b = fract(seed.w * 357.1), mag = pow(a, 9.0);
  vec3 c = mix(mix(vec3(1.0, 0.62, 0.36), vec3(0.62, 0.78, 1.0), b), uColA, 0.35);
  float tw = 1.0 + uStarsLit.y * sin(uTime * (2.0 + 5.0 * b) + 40.0 * a);
  vec3 at = seed.xyz * 900.0;
  float px = 0.75 + 1.7 * mag;
  streak(uCamPos + at, uOldPos + at, px * 2.0 * uTanH * 900.0 / uRes.y, c * (0.16 + 0.45 * a * a + 3.2 * mag) * tw * uStarsLit.x, 1.0);
}`;
/**
 * How the points move. Each system has ONE function that says where a point is: its seed and the state of its system
 * go in, its place comes out (and in w how far along its way it is, 0..1, where that way begins again at its end). A
 * streak asks it twice, with this frame's state and with the last frame's, so it always says how the point moved.
 * Plain sums on floats only: the test runs this very text.
 */
export const MOTION = String.raw`
// The dust: riding the disk the way its gas turns, or (the share of it that falls) round and round on a closing
// spiral, faster and faster. time: the disk's; reach: how far the disk has grown; fallen: how far the falling part is
vec4 dustAt(float sx, float sy, float sz, float sw, float time, float reach, float fallen, float share) {
  float a = fract(sw * 57.3);
  float b = fract(sw * 713.9);
  if (sw < share) {
    float x = fract(sx + fallen);
    float r = 30.0 * exp(-3.3 * x);
    float az = sy * TAU - 34.0 * keplerian(30.0) / 0.825 * (exp(4.95 * x) - 1.0);
    return vec4(r * cos(az), r * (sz - 0.5) * 0.35, r * sin(az), x);
  }
  float far = pow(sx, 0.7);
  float r = 2.5 + (max(reach, 3.0) - 0.5) * far;
  float az = sy * TAU - keplerian(2.5 + 19.5 * far) * time; // at the speed of its place in the grown disk
  float tilt = (sz - 0.5) * (0.20 + 0.25 * a * a);
  return vec4(r * cos(az), r * tilt * sin(az + 40.0 * a) + (b - 0.5) * 0.5, r * sin(az), 0.5);
}
// The sparks of an explosion, age beats after it. thin: 1 when they fly in the disk's plane
vec4 sparkAt(float sx, float sy, float sz, float age, float thin) {
  float z = (sx * 2.0 - 1.0) * mix(1.0, 0.10, thin);
  float h = sqrt(max(0.0, 1.0 - z * z));
  float r = 1.0 + (9.0 + 75.0 * sz * sz) * (1.0 - exp(-max(age, 0.0) / 3.5));
  return vec4(r * h * cos(sy * TAU), r * z, r * h * sin(sy * TAU), 0.5);
}
// The rope a star is torn into: along the way of streamPath, from its head back over len of that way. flow: how far
// its sparks have gone along it, toward the hole. It is made of strands that wind round it
vec4 ropeAt(float sx, float sw, float head, float len, float flow, float az0) {
  float a = fract(sw * 57.3);
  float b = fract(sw * 713.9);
  float c = pow(fract(sw * 1931.7), 0.45);
  float x = fract(sx - flow);
  float w = head - len * x;
  float drawn = smoothstep(0.02, 0.35, len);
  float f = 1.0 - clamp(w, 0.0, 1.0);
  float r = 1.7 + 31.0 * pow(f, 1.6);
  float az = az0 - (1.1 * w + 15.0 * w * w * w * w);
  float px = r * cos(az);
  float py = r * (0.05 + 0.30 * f) * sin(az * 0.9 + 1.2);
  float pz = r * sin(az);
  float wide = mix(0.8, 0.12 + 0.045 * sqrt(r * r + py * py), drawn);
  float cz = a * 2.0 - 1.0;
  float cr = sqrt(max(0.0, 1.0 - cz * cz)) * c;
  float ox = cr * cos(b * TAU);
  float oy = cz * c;
  float oz = cr * sin(b * TAU);
  float st = TAU * floor(a * 5.0) / 5.0 + w * 55.0;
  float arm = 0.35 + 0.6 * a;
  ox = mix(ox, cos(az) * cos(st) * arm + ox * 0.7, drawn);
  oy = mix(oy, sin(st) * arm + oy * 0.7, drawn);
  oz = mix(oz, sin(az) * cos(st) * arm + oz * 0.7, drawn);
  return vec4(px + ox * wide, py + oy * wide, pz + oz * wide, x);
}
`;
// From where a point was to where it is; one that began its way anew in this frame has no streak
const FROM = String.raw`
vec3 from(vec4 old, vec4 now) { return abs(now.w - old.w) > 0.5 ? now.xyz : old.xyz; }
`;
const DUST_VS = MOTION + FROM + String.raw`
uniform vec4 uDust;     // the state of the dust: the disk's time, its reach, how far the falling part has fallen, its share
uniform vec3 uDustWas;  // and the first three of it a frame ago
uniform float uDustLit; // the dust's light
void main() {
  float a = fract(seed.w * 57.3), b = fract(seed.w * 713.9);
  vec4 now = dustAt(seed.x, seed.y, seed.z, seed.w, uDust.x, uDust.y, uDust.z, uDust.w);
  vec4 old = dustAt(seed.x, seed.y, seed.z, seed.w, uDustWas.x, uDustWas.y, uDustWas.z, uDust.w);
  float r = length(now.xz), reach = max(uDust.y, 3.0) + 2.0;
  float fade = seed.w < uDust.w ? smoothstep(0.0, 0.15, now.w) * smoothstep(1.2, 2.0, r) * 1.5
    : (1.0 - smoothstep(reach - 3.0, reach, r)) * step(0.02, uDust.y);
  float v = sqrt(0.5 / max(r, 1.5));
  vec3 way = normalize(vec3(now.z, 0.0, -now.x));
  float doppler = sqrt(1.0 - v * v) / (1.0 - v * dot(way, normalize(uCamPos - now.xyz)));
  float bright = (0.12 + 1.8 * pow(b, 7.0)) * pow(doppler, 2.4);
  streak(now.xyz, from(old, now), 0.008 + 0.022 * a * a + 0.04 * pow(b, 16.0), heatCol(clamp(1.0 - r / 17.0 + 0.3 * (a - 0.5) + 0.8 * (doppler - 1.0), 0.0, 0.95)) * bright * fade * uDustLit, 0.85 * behind(now.xyz));
}`;
const SPARKS_VS = MOTION + FROM + String.raw`
uniform vec3 uBurst;     // the explosion's sparks: beats since it, their light, how thin the sheet is they fly in
uniform float uBurstWas; // their beats a frame ago
void main() {
  float a = fract(seed.w * 57.3), b = fract(seed.w * 713.9);
  vec4 now = sparkAt(seed.x, seed.y, seed.z, uBurst.x, uBurst.z), old = sparkAt(seed.x, seed.y, seed.z, uBurstWas, uBurst.z);
  float cool = exp(-uBurst.x / (2.0 + 5.0 * a));
  streak(now.xyz, from(old, now), 0.03 + 0.05 * b * b, heatCol(clamp(0.25 + cool, 0.0, 1.0)) * (0.3 + 2.5 * b * b * b) * cool * uBurst.y, 0.5 * behind(now.xyz));
}`;
// The star that comes too close in the build: a ball, then a rope of light wound round the hole
const STREAM_VS = MOTION + FROM + String.raw`
uniform vec4 uStream;    // how far its head has come (0 far out, 1 in the hole), how long it is drawn out, its flow, its light
uniform vec3 uStreamWas; // the first three of it a frame ago
uniform float uStreamAt; // the angle it comes in from
void main() {
  float b = fract(seed.w * 713.9), c = fract(seed.w * 1931.7);
  vec4 now = ropeAt(seed.x, seed.w, uStream.x, uStream.y, uStream.z, uStreamAt);
  vec4 old = ropeAt(seed.x, seed.w, uStreamWas.x, uStreamWas.y, uStreamWas.z, uStreamAt);
  float x = now.w, w = uStream.x - uStream.y * x, drawn = smoothstep(0.02, 0.35, uStream.y);
  float ends = smoothstep(0.0, 0.03, x) * (1.0 - smoothstep(0.85, 1.0, x)) * step(w, 1.0) * step(0.0, w);
  ends = mix(1.0, ends, drawn) * (1.0 - smoothstep(0.78, 0.98, w));
  float hot = clamp(0.95 - length(now.xyz) / 40.0 - 0.42 * pow(c, 0.45) + 0.2 * (b - 0.5), 0.12, 0.95); // white in its heart, red at its skin
  streak(now.xyz, from(old, now), 0.018 + 0.026 * b * b, heatCol(hot) * (0.22 + 1.5 * b * b * b * b * b) * ends * uStream.w, 0.6 * behind(now.xyz));
}`;
const NOISE = String.raw`
uniform highp sampler3D uNoise;
float nz(vec3 p) { vec3 i = floor(p), f = p - i; return textureLod(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / 64.0, 0.0).r; } // 0..1
`;
const ROCKS_VS = String.raw`
attribute vec4 seed;
uniform vec4 uRocks; // the disk's time, how many there are (0..1), how far the blast throws them, how hot they are
varying vec3 vW, vN;
varying float vR, vBehind;
void main() {
  float a = fract(seed.w * 57.3), b = fract(seed.w * 713.9), c = fract(seed.w * 1931.7);
  float r = 5.5 + 15.0 * seed.x + uRocks.z * (6.0 + 30.0 * c);
  float az = seed.y * TAU - keplerian(5.5 + 15.0 * seed.x) * uRocks.x;
  float tilt = (seed.z - 0.5) * 0.30;
  vec3 at = vec3(r * cos(az), r * tilt * sin(az + 40.0 * a), r * sin(az));
  float size = (0.05 + 0.32 * pow(b, 5.0)) * smoothstep(a, a + 0.12, uRocks.y * 1.12);
  float hid;
  vec3 shown = bent(at, uCamPos, hid);
  size *= smoothstep(0.7, 2.2, dot(shown - uCamPos, uCamF)) * (1.0 - hid); // none ever fills the picture
  vec3 p = position * (0.35 + 1.15 * nz(position * 1.25 + seed.xyz * 50.0)) * vec3(1.0, 0.6 + 0.4 * c, 0.8);
  vec3 ax = normalize(seed.xyz - 0.5 + 1e-3);
  float th = uRocks.x * (0.10 + 0.5 * c) + 30.0 * a, co = cos(th), si = sin(th);
  vec3 q = p * co + cross(ax, p) * si + ax * dot(ax, p) * (1.0 - co);
  vN = position * 2.3 + seed.xyz * 30.0;
  vW = at + q * size;
  vR = r;
  vBehind = behind(at);
  vec3 s = seen(shown + q * size, uCamPos, uCamR, uCamU, uCamF, uTanH);
  if (s.z < 0.15 || size < 1e-4) { gl_Position = vec4(3.0, 3.0, 3.0, 1.0); return; }
  gl_Position = vec4(s.x * 2.0 * uRes.y / uRes.x, s.y * 2.0, depthOf(s.z), 1.0) * s.z;
}`;
const ROCKS_FS = String.raw`
uniform vec4 uRocks;
varying vec3 vW, vN;
varying float vR, vBehind;
void main() {
  vec3 V = normalize(uCamPos - vW);
  vec3 n = cross(dFdx(vW), dFdy(vW));
  float nn = dot(n, n);
  n = nn > 1e-20 ? n * inversesqrt(nn) : V; // (nothing, where a triangle is seen edge on or a rock is still a point)
  if (dot(n, V) < 0.0) n = -n;
  float g = nz(vN * 3.0), g2 = nz(vN * 9.0 + 7.0);
  n = normalize(n + 0.6 * (vec3(g, nz(vN * 3.0 + 21.0), g2) - 0.5));
  vec3 L = -normalize(vW);
  float light = 0.35 + 60.0 / (vR * vR);
  vec3 fire = mix(uColB, uColA, clamp(1.3 - vR / 14.0, 0.0, 1.0));
  float dif = max(dot(n, L), 0.0), rim = pow(max(0.0, 1.0 - max(dot(n, V), 0.0)), 4.0) * max(dot(-V, L), 0.0);
  vec3 col = fire * (0.16 + 0.60 * g * g2) * (dif * light) + fire * rim * light * 0.16 + mix(uColC, uColB, 0.3) * 0.03 * (0.4 + g);
  col += uColB * smoothstep(0.62, 0.80, nz(vN * 1.6 + 3.0)) * uRocks.w * 6.0 / (vR * vR); // embers in them
  float hidden = cover() * vBehind * 0.92;
  gl_FragColor = vec4(col * uLit * uDim, 1.0 - hidden);
}`;
// APHEX at the drop: the wordmark across the picture, lit from the hole behind it, its light in shafts toward the
// camera; at its end the hole takes it (it winds round it and falls in). Over it, the flash of an explosion.
const FRONT_FS = String.raw`
uniform sampler2D uSdf;
uniform vec2 uRes, uHoleAt;
uniform vec4 uBig;   // where it stands (picture heights from the middle), half its width, its light
uniform vec2 uBigIn; // how far the hole has taken it, the beat in it
uniform float uBang, uLit, uTime;
uniform vec3 uColA, uColB, uColC;
varying vec2 vUv;
float dist(vec2 p) {
  vec2 b = vec2(1.0, 0.25), q = clamp(p, -b, b);
  return (texture2D(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5)).r - 0.5) * 0.25 + length(p - q);
}
void main() {
  vec4 col = vec4(0.0);
  if (uBig.w > 0.001) {
    vec2 asp = vec2(uRes.x / uRes.y, 1.0);
    vec2 p = (vUv - 0.5) * asp, h = (uHoleAt - 0.5) * asp;
    // taken: every point turns round the hole and is drawn toward it, the near ones first
    vec2 v = p - h;
    float l = max(length(v), 1e-4), k = uBigIn.x;
    float an = -5.0 * k * k / (0.25 + l * 2.2);
    v = mat2(cos(an), sin(an), -sin(an), cos(an)) * v * (1.0 + 1.6 * k * k / (l + 0.04));
    vec2 lp = (v + h * (1.0 - k) - uBig.xy * (1.0 - k)) / uBig.z;
    vec2 lh = (h - uBig.xy) / uBig.z;
    float px = 1.2 / (uRes.y * uBig.z) * (1.0 + 6.0 * k);
    float d = dist(lp);
    float body = smoothstep(px, -px, d);
    // the light through and round it, from the hole
    float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float sh = 0.0, w = 1.0, sum = 0.0;
    vec2 st = (lh - lp) * (0.5 / 18.0), q = lp + st * j;
    for (int i = 0; i < 18; i++) { sh += smoothstep(0.02, -0.02, dist(q)) * w; sum += w; w *= 0.88; q += st; }
    sh /= sum;
    vec2 q2 = lp * vec2(8.0, 9.0);
    float wp = nz(vec3(q2 * 0.6, uTime * 0.5));
    float fire = 0.52 * nz(vec3(q2 + wp * 2.2 + vec2(0.0, -uTime * 1.5), uTime * 0.5)) + 0.30 * nz(vec3(q2 * 2.4 + wp * 3.0 + vec2(0.0, -uTime * 3.2), 9.0 + uTime))
      + 0.18 * nz(vec3(q2 * 5.6 + wp * 4.0 + vec2(0.0, -uTime * 5.5), 21.0));
    float edge = exp(-abs(d) * 230.0) + 0.22 * exp(-abs(d) * 48.0), halo = exp(-max(d, 0.0) * 9.0);
    vec3 A = mix(uColA, vec3(1.0), 0.35);
    float burn = smoothstep(0.36, 0.84, fire + 0.05 * uBigIn.y);
    vec3 c = body * mix(mix(uColB * 0.16, uColB * 0.95, smoothstep(0.0, 0.62, burn)), A * 1.05, smoothstep(0.55, 1.0, burn));
    c += A * edge * (0.42 + 0.25 * uBigIn.y) + mix(uColB, uColA, 0.2) * sh * (0.12 + 0.20 * uBigIn.y) * (1.0 - body);
    float a = clamp(max(body, 0.06 + 0.42 * halo), 0.0, 1.0);
    col = vec4(c, a) * uBig.w;
  }
  if (uBang > 0.001) { // it fills the picture, then falls back to where it came from
    vec2 g = (vUv - uHoleAt) * vec2(uRes.x / uRes.y, 1.0);
    col.rgb += mix(uColA, vec3(1.0), 0.4) * (0.30 * uBang * uBang + uBang * exp(-dot(g, g) * 5.0 / (0.25 + uBang)));
  }
  gl_FragColor = col * uLit;
}`;

/** `n` seeds of four numbers 0..1, the same every time. */
function seeds(n: number, seed: number): Float32Array {
  const r = random(seed), out = new Float32Array(n * 4);
  for (let i = 0; i < out.length; i++) out[i] = r();
  return out;
}
function random(seed: number): () => number {
  let s = seed;
  return function () { s = (s * 48271) % 2147483647; return s / 2147483647; };
}
function noiseTexture(): THREE.Data3DTexture {
  const r = random(90210), d = new Uint8Array(64 * 64 * 64);
  for (let i = 0; i < d.length; i++) d[i] = Math.floor(r() * 256);
  const t = new THREE.Data3DTexture(d, 64, 64, 64);
  t.format = THREE.RedFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/** One camera on the hole. */
interface Shot {
  elev: number;   // camera height above the disk plane (radians)
  roll: number;   // horizon tilt (radians)
  dist: number;   // distance from the hole (horizon radii)
  fov: number;    // vertical field of view (degrees)
  aim: number;    // how far above the hole the camera looks (world units)
  aimX: number;   // and how far to the side
}
// The groove's looks: every second phrase glides to the next. Look 0 is the reference's own opening shot, tilted the
// same way but from above the disk: from below, the disk's near side would cross the inscription.
const LOOKS: Shot[] = [
  { elev: 0.14, roll: 0.42, dist: 22.4, fov: 42, aim: 0.8, aimX: -0.6 },
  { elev: 0.10, roll: -0.28, dist: 24, fov: 42, aim: 1.0, aimX: 0.6 },
  { elev: 0.04, roll: 0.05, dist: 26, fov: 42, aim: 1.2, aimX: 0 },
  { elev: 0.26, roll: 0.16, dist: 25, fov: 42, aim: 1.0, aimX: -0.4 },
];
// The peak's: every phrase swings to the next.
const PEAKS: Shot[] = [
  { elev: 0.17, roll: 0.36, dist: 15.5, fov: 54, aim: 0.8, aimX: -0.8 },
  { elev: 0.12, roll: -0.16, dist: 11.5, fov: 66, aim: 0.9, aimX: 1.8 },
  { elev: 0.80, roll: 0.2, dist: 16, fov: 56, aim: 0, aimX: 0 },
  { elev: 0.035, roll: 0.0, dist: 17, fov: 52, aim: 0.8, aimX: 0 },
  { elev: 0.36, roll: -0.45, dist: 13, fov: 60, aim: 0.4, aimX: 0.8 },
];

// The breakdown's way (`at`: 0..1 of it): low in to the disk, through it, along its underside among the rocks, in to the
// inner rim where the shadow fills the picture, then up high, the whole spiral below, and down to where the build begins.
// (It looks a little over the hole: the inscription round it must stand clear of the picture's top edge.)
const WAY: Array<Shot & { at: number }> = [
  { at: 0.00, elev: 0.15, roll: -0.05, dist: 18, fov: 52, aim: 0.8, aimX: -0.6 },
  { at: 0.20, elev: 0.11, roll: -0.14, dist: 10.5, fov: 64, aim: 0.9, aimX: 1.6 },
  { at: 0.48, elev: -0.20, roll: 0.16, dist: 12, fov: 67, aim: 0.8, aimX: -1.6 },
  { at: 0.72, elev: -0.07, roll: -0.10, dist: 6.9, fov: 84, aim: 1.0, aimX: 0.6 },
  { at: 0.92, elev: 0.68, roll: 0.34, dist: 14, fov: 62, aim: 0.5, aimX: 0 },
  { at: 1.00, elev: 0.50, roll: 0.32, dist: 16, fov: 60, aim: 0.4, aimX: 0 },
];

const SIGN_DEPTH = 18;  // how far behind the hole the sign hangs
// The reference's disk temperature for its settings (10^7 solar masses, accretion 5e-4 Eddington, spin 0.99)
const DISK_ARG = 1.0361e20;
const PEAK_T = 49222;

/**
 * Its own exit and entrance (transitions-interface.md): it swallows the picture. Leaving, the camera falls into the
 * hole: it rises over the disk, spirals in and dives down the axis; the shadow swells over the frame, the disk's fire
 * and the ring of APHEX sweep out past its edges, and the frame ends black. Coming in, it comes back out of the dark
 * (the fall played backwards); when its story begins at the beginning there is no hole yet, and the stars come up out
 * of the black instead.
 */
export const MOVES: Moves = {
  exit: { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 7, under: 'fade' } },
  arrive: { drop: { own: 1, under: 'cut' }, break: { own: 12, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
};
/** The fall: where it ends (horizon radii from the hole: its shadow covers the frame from about 4), how high over
 *  the disk the camera dives from (radians), and how far round the hole it spirals on the way (radians). */
export const FALL = { END: 3.5, ELEV: 1.15, SPIRAL: 1.4 };

/**
 * How far into the hole its own move is, 0 (the usual picture) to 1 (fallen in: black): its exit, or its entrance
 * played backwards. 0 whenever no own move plays. A pure function of the frame's change fields, so a change that
 * runs backwards undoes it exactly.
 */
export function fallOf(f: Frame): number {
  return !f.own ? 0 : clamp01(f.exit > 0 ? f.exit : 1 - f.arrive);
}

function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
function ease(x: number): number { const c = clamp01(x); return c * c * (3 - 2 * c); }
function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }

/** A value that glides to its target with no jolt (critically damped; exact for any step, so a stall is safe). */
class Glide {
  v = 0;
  constructor(public x: number) {}
  to(target: number, dt: number, tau: number): number {
    const w = 2 / tau, d = this.x - target;
    if (this.v * d > 0) this.v *= Math.exp(-dt / 0.15); // its target is behind it now: it brakes
    const t = (this.v + w * d) * dt, e = Math.exp(-w * dt);
    this.v = (this.v - w * t) * e;
    this.x = target + (d + t) * e;
    return this.x;
  }
  set(x: number): void { this.x = x; this.v = 0; }
}

/**
 * The way the star that comes too close takes into the hole: w 0 far out, 1 at the horizon; az the angle it comes in
 * from. The rope of it (STREAM_VS) lies on the same way: `path` there is this.
 */
export function streamPath(w: number, az0: number, to: THREE.Vector3): THREE.Vector3 {
  const f = 1 - clamp01(w), r = 1.7 + 31 * Math.pow(f, 1.6), az = az0 - (1.1 * w + 15 * w * w * w * w);
  return to.set(r * Math.cos(az), r * (0.05 + 0.30 * f) * Math.sin(az * 0.9 + 1.2), r * Math.sin(az));
}

/** The birth's beats, before (below 0) and after its supernova. */
export const BIRTH = { SHRINK: 2, DARK: 0.4, DISK: 3 };

/**
 * The beat of the intro on which the star explodes: half way through what is left of the intro when the show comes in
 * (eight bars in at most), on a bar line if that leaves room (the star must be seen, and the young hole after it).
 */
export function novaBeat(start: number, end: number): number {
  const mid = start + Math.min(32, (end - start) * 0.5);
  const bar = Math.round(mid / 4) * 4;
  return bar - start >= 3 && end - bar >= 4 ? bar : Math.ceil(mid);
}

/** The hole takes the inscription: how far into a peak for the first time, for how many beats (to a phrase line), how often. */
export const TAKE = { AT: 48, LONG: 32, EVERY: 96 };
/**
 * How far the hole has the letters, `b` beats into a peak with `left` still to come (null: nobody knows): 0 they stand,
 * 1 they are light on its ring. It gives them back before the peak ends, so it does not begin what it cannot finish.
 */
export function takenAt(b: number, left: number | null): number {
  const x = b - TAKE.EVERY * Math.floor(b / TAKE.EVERY) - TAKE.AT;
  if (x <= 0 || x >= TAKE.LONG || (left !== null && TAKE.LONG - x > left)) return 0;
  return ease(x / 9) * (1 - ease((x - TAKE.LONG + 7) / 7));
}

/** What a chapter asks of the picture; everything glides there. */
interface Want extends Shot {
  tau: number;     // how fast the camera gets there (seconds)
  spin: number;    // how far the camera goes round the hole a beat (radians; the way the gas turns)
  reach: number;   // the disk's
  nebula: number;
  dust: number;
  fall: number;    // the share of the dust that falls in
  rocks: number;
  crown: number;   // the inscription's light and its size against today's
  crownSize: number;
  veil: number;    // how far a cloud of gas stands before the inscription (1: over all of it)
  taken: number;   // how far the hole has drawn the inscription into its ring of light (1: nothing of it is left)
  jets: number;
  shafts: number;
  keep: number;
  shake: number;
  shutter: number;
  hot: number;     // the disk's heat (a factor on its temperature's fourth power)
  rush: number;    // how fast the disk turns
  bright: number;
}

/** The scene's own state: the chapters, the camera, the beat-driven disk. Drives the uniforms of every pass and mesh. */
export class Hole {
  u = {
    uCamPos: { value: new THREE.Vector3() }, uCamR: { value: new THREE.Vector3() }, uCamU: { value: new THREE.Vector3() },
    uCamF: { value: new THREE.Vector3() }, uTanH: { value: 0.38 },
    uDiskTime: { value: 0 }, uBright: { value: 1 }, uThin: { value: 0.75 }, uRingBoost: { value: 7 },
    uDiskArg: { value: DISK_ARG }, uPeakT: { value: PEAK_T }, uWave: { value: 0 }, uPalMix: { value: 0.75 },
    uSignC: { value: new THREE.Vector3() }, uSignR: { value: new THREE.Vector3() }, uSignU: { value: new THREE.Vector3() },
    uSignN: { value: new THREE.Vector3() }, uCrown: { value: new THREE.Vector4(0.24, 0.06, 1, 0.18) },
    uSignDs: { value: 40 }, uSweep: { value: -3 }, uSignGlow: { value: 1 }, uVeil: { value: 0 }, uVeilLit: { value: 1 }, uJet: { value: 0 }, uJetLen: { value: 6 }, uLit: { value: 1 },
    uMass: { value: 1 }, uReach: { value: 20 }, uOuter: { value: 20 }, uStar: { value: new THREE.Vector3() },
    uNova: { value: new THREE.Vector4(1, 0, 0, 1) }, uGuest: { value: new THREE.Vector4() }, uTwin: { value: new THREE.Vector4() }, uChirp: { value: new THREE.Vector2() }, uNebula: { value: 0.5 }, uKnots: { value: 0 }, uBeatAt: { value: 0 }, uKeep: { value: 0.5 },
    uDim: { value: 1 },
    uHoleAt: { value: new THREE.Vector2(0.5, 0.5) }, uRipple: { value: new THREE.Vector3(9, 1, 0) }, uRipple2: { value: new THREE.Vector3(9, 1, 0) },
    uShafts: { value: 0 }, uShake: { value: new THREE.Vector2() },
    uDust: { value: new THREE.Vector4() }, uDustWas: { value: new THREE.Vector3() }, uDustLit: { value: 0 },
    uBurst: { value: new THREE.Vector3() }, uBurstWas: { value: 0 },
    uStream: { value: new THREE.Vector4() }, uStreamWas: { value: new THREE.Vector3() }, uStreamAt: { value: 0 }, uRocks: { value: new THREE.Vector4() },
    uStarsLit: { value: new THREE.Vector2(1, 0.2) }, uShutter: { value: 1 },
    uBig: { value: new THREE.Vector4(0, 0, 0.7, 0) }, uBigIn: { value: new THREE.Vector2() }, uBang: { value: 0 },
  };
  /** How much the page's bloom takes of it (Scene.bloom): less near the hole, where it would fill the shadow with light. */
  bloom = 0.28;
  /** Where the camera stood a frame ago: only the streaks read it. */
  old = {
    uOldPos: { value: new THREE.Vector3() }, uOldR: { value: new THREE.Vector3() }, uOldU: { value: new THREE.Vector3() },
    uOldF: { value: new THREE.Vector3() }, uOldTanH: { value: 0.38 },
  };
  private lastT = Infinity;
  private lastFrame = -Infinity;
  private last: Chapter | null = null; // the chapter of the frame before
  private az = 1.66;
  private cam = { elev: new Glide(0.14), roll: new Glide(0.42), dist: new Glide(Math.log(22)), fov: new Glide(42), aim: new Glide(0.8), aimX: new Glide(-0.6) };
  private g: { [k: string]: Glide } = {};
  private heat = 0;
  /** Beats since the supernova (below 0: to it); Infinity: the hole was there before the show came in. */
  private born = Infinity;
  private bornAt = 0;      // the beat of the intro it explodes on
  private wait = 1;        // how many beats the star is seen before that
  private built = 0;  // how far the build is, as the scene shows it: it never runs back
  private blow = 0;   // the blast's push on the rocks
  /** The move under way is light alone (it began under the star). */
  private bare = false;
  /** Beats since the last drop burst (its flash, the wordmark's landing), and seconds since that flash. */
  private burst = Infinity;
  private flashed = Infinity;
  private dark = 1;   // the breath's light: 1 all of it
  private lastIn = 0; // the beats into its chapter of the frame before
  private target = new THREE.Vector3();
  private worldUp = new THREE.Vector3(0, 1, 0);
  private tmp = new THREE.Vector3();
  private want: Want = { elev: 0, roll: 0, dist: 1, fov: 1, aim: 0, aimX: 0, tau: 1, spin: 0, reach: 0, nebula: 0, dust: 0, fall: 0, rocks: 0,
    crown: 0, crownSize: 0, veil: 0, taken: 0, jets: 0, shafts: 0, keep: 0, shake: 0, shutter: 0, hot: 0, rush: 0, bright: 0 };

  constructor() { this.place(0, 0, 0); this.keepOld(); }

  /** What each chapter asks for. `b` its beats so far, `p` 0..1 through it. */
  private chapter(s: Story, variant: number): Want {
    const w = this.want, b = Math.max(0, s.beatsIn), p = clamp01(s.p);
    const more = Math.min(1, Math.max(0, s.drops - 1) * 0.5); // every drop raises the stakes
    const shot = function (x: Shot): void { w.elev = x.elev; w.roll = x.roll; w.dist = x.dist; w.fov = x.fov; w.aim = x.aim; w.aimX = x.aimX; };
    const turn = function (list: Shot[], i: number): Shot { return list[((i % list.length) + list.length) % list.length]; };
    // what most chapters share
    w.tau = 2.6; w.spin = 0.025; w.reach = 20; w.nebula = 0.5; w.dust = 0.5; w.fall = 0.04; w.rocks = 0.12; w.crown = 0.8; w.crownSize = 0.66; w.veil = 0; w.taken = 0;
    w.jets = 0; w.shafts = 0; w.keep = 0.5; w.shake = 0; w.shutter = 1.2; w.hot = 1; w.rush = 1; w.bright = 0.85;
    if (s.chapter === 'intro') {
      // the star, its end, and the young hole with the first ring of gas round it
      const g = this.born;
      const near = ease((1 + g / this.wait) / 0.75);
      shot({ elev: 0.16, roll: 0.12, dist: g < 0 ? 150 * Math.pow(33 / 150, near) : lerp(34, 27, ease(g / 16)), fov: 40, aim: 0, aimX: 0 });
      if (g === Infinity) w.dist = 28; // back at the beginning with the hole long there: it lies quiet
      w.tau = g < 0 ? 0.25 : 1.6;
      w.spin = g < 0 ? 0.012 : 0.03;
      w.reach = g < BIRTH.DISK ? 1.6 : lerp(2.4, 10, ease((g - BIRTH.DISK) / 16));
      w.nebula = g < 0 ? 0.13 : lerp(0.2, 1.0, ease(g / 6));
      w.dust = g < 2 ? 0 : 0.9; w.fall = 0.6; w.rocks = 0;
      w.crown = 0.75 * ease((g - 8) / 6); w.crownSize = 0.6;
      w.hot = 0.8;
    } else if (s.chapter === 'groove') {
      // it feeds and grows: the disk spreads, the hole comes nearer
      const k = ease(Math.max(p, Math.min(1, b / 64)));
      shot(turn(LOOKS, Math.floor(variant / 2)));
      w.dist *= lerp(1.22, 1, k);
      w.reach = lerp(10, 20, k);
      w.nebula = lerp(0.95, 0.6, k);
      w.fall = lerp(0.4, 0.1, k);
      w.dust = 0.7;
    } else if (s.chapter === 'breakdown') {
      // down into the disk, and afloat in it: slowly round the hole among the dust and the rocks. A long one goes a way
      // (its shots by p, so that its end is a place its beginning was not); a short one from the decks has no time for
      // it, and sways over the disk. From the microphone nobody knows the length: it sets out half way (40 beats, as p has
      // it at first), and a breakdown that ends while it is under the disk is lifted up through it by the build
      const len = s.beatsLeft !== null ? b + s.beatsLeft : p > 0.02 ? b / p : 40;
      const far = ease((len - 16) / 48), sw = Math.sin(b * Math.PI / 24), sw2 = Math.sin(b * Math.PI / 38 + 1);
      let i = 1;
      while (i < WAY.length - 1 && p > WAY[i].at) i++;
      const from = WAY[i - 1], to = WAY[i], x = (p - from.at) / (to.at - from.at);
      const go = function (k: keyof Shot, sway: number, here: number): number { return lerp(here, lerp(from[k], to[k], x) + 0.4 * sway, far); };
      shot({ elev: go('elev', 0, 0.115 + 0.055 * Math.cos(b * Math.PI / 24)), roll: go('roll', 0.12 * sw2, -0.12 + 0.12 * sw2), dist: go('dist', 1.3 * sw2, 10.5 + 1.3 * sw2),
        fov: go('fov', 0, 64), aim: go('aim', 0, 0.9), aimX: go('aimX', 2.2 * sw, 2.2 * sw) });
      const under = far * ease(1 - Math.abs(p - 0.5) / 0.3), rim = far * ease(1 - Math.abs(p - 0.75) / 0.2);
      w.tau = 3.8; w.spin = 0.030; w.keep = 0.72; w.shutter = 0.8;
      w.dust = 1.25; w.rocks = 0.55 + 0.35 * under; w.crown = 0.5; w.crownSize = 0.5; w.nebula = 0.9 - 0.35 * under; w.hot = 0.75 + 0.35 * rim; w.rush = 0.55; w.fall = 0.12 + 0.2 * rim; w.bright = 0.5;
      // down in the disk its gas closes over the letters; they come out of it as we near the inner rim
      w.veil = far * ease((p - 0.30) / 0.13) * (1 - ease((p - 0.60) / 0.13));
    } else if (s.chapter === 'build') {
      // round and round, faster and nearer; a star comes too close and is torn apart
      const k = p * p;
      w.keep = s.drops % 2 === 1 ? 0.5 : lerp(0.6, 0.78, p); // a second hole's ring of light would leave rings behind
      shot({ elev: lerp(0.40, 0.30, p), roll: lerp(0.30, -0.42, p), dist: lerp(16, 10.5, p), fov: lerp(58, 82, k), aim: 0.4, aimX: 0 });
      w.tau = 1.3; w.spin = 0.04 + 0.34 * p * k; w.shutter = lerp(1, 3.2, p); w.shake = k;
      w.dust = lerp(1.2, 3.2, p); w.rocks = lerp(0.6, 1, p); w.crown = s.drops % 2 === 1 ? 0 : lerp(0.5, 1.1, p); w.crownSize = 0.5;
      w.hot = lerp(0.8, 1.7, k); w.rush = lerp(0.8, 4, k); w.fall = lerp(0.2, 0.6, p); w.nebula = 0.8; w.shafts = 0.35 * k; w.bright = lerp(0.5, 0.62, p);
    } else if (s.chapter === 'drop') {
      // it takes everything, and throws it back out
      shot({ elev: lerp(0.62, 0.20, ease(b / 8)), roll: lerp(-0.5, 0.2, ease(b / 10)), dist: lerp(17, 25, ease(b / 8)), fov: lerp(66, 46, ease(b / 6)), aim: 0, aimX: 0 });
      w.tau = 0.5; w.spin = 0.10 * (1 - ease(b / 16)) + 0.035;
      w.reach = 22; w.jets = 1; w.shafts = 0.9; w.keep = 0.4; w.shake = 0.7 * Math.exp(-b / 3); w.shutter = 2;
      w.dust = 1.6; w.rocks = 1; w.crown = ease((b - 13) / 3); w.crownSize = 0.68; w.hot = 1.5; w.rush = 1.7; w.nebula = 1.1; w.bright = 0.7;
    } else if (s.chapter === 'peak') {
      // the hole at its fullest
      shot(turn(PEAKS, Math.floor(b / 16)));
      w.tau = 0.9; w.spin = 0.045 + 0.02 * more;
      w.reach = 22 + 2 * more; w.jets = 0.62 + 0.3 * more; w.shafts = 0.5 + 0.2 * more; w.shutter = 1.6;
      w.dust = 1.4 + 0.6 * more; w.rocks = 0.9; w.crown = 1; w.crownSize = 0.68; w.hot = 1.35 + 0.3 * more; w.rush = 1.5; w.nebula = 1; w.fall = 0.25; w.bright = 0.55;
      w.taken = takenAt(b, s.beatsLeft);
    } else {
      // it has won: it draws everything in, and the camera with it, slower and slower, and never quite there
      const k = Math.max(1 - Math.exp(-b / 40), 0.75 * ease(p)), sw = Math.sin(b * Math.PI / 32);
      shot({ elev: lerp(0.18, 0.50, k) + 0.05 * sw, roll: lerp(0.2, 0.5, k) + 0.06 * sw, dist: 22 * Math.pow(7.2 / 22, k), fov: lerp(46, 56, k), aim: 0, aimX: 0.35 * sw });
      w.tau = 3.2; w.spin = 0.035; w.keep = 0.62;
      w.reach = lerp(20, 5.2, k); w.dust = 1.9; w.fall = lerp(0.5, 0.95, k); w.rocks = lerp(0.8, 0.45, k);
      w.taken = ease((Math.max(k, 0.9 * p) - 0.42) / 0.40); // the letters go in before us
      w.crown = lerp(0.8, 0.3, k); w.crownSize = 0.5; w.hot = lerp(1, 0.5, k); w.rush = lerp(1, 1.4, k); w.nebula = lerp(0.8, 0.9, k); w.shutter = 1.8; w.bright = lerp(0.65, 0.42, k);
    }
    return w;
  }

  private glide(name: string, target: number, dt: number, tau: number, fresh: boolean): number {
    const g = this.g[name] || (this.g[name] = new Glide(target));
    if (fresh) g.set(target);
    return g.to(target, dt, tau);
  }

  update(f: Frame): void {
    const a = f.audio, u = this.u, s = f.story;
    const dt = Math.min(Math.max(f.dt, 0), 0.1);
    const db = dt * Math.max(0, a.bpm || 0) / 60; // this frame in beats
    const int = clamp01(a.intensity);
    this.keepOld();
    // Unseen until now: its first frame, or frames of the page went by without it. Where its move stands does not say
    // so (an entrance under the star is lit at its very beginning), and time does not (the page may have stood still)
    const n = f.frame ?? this.lastFrame + 1, unseen = n - this.lastFrame > 1;
    this.lastFrame = n;
    const fresh = f.t < this.lastT || (unseen && f.t === this.lastT); // a fresh entry (also after a visit of one frame)
    this.lastT = f.t;
    const turned = fresh || s.chapter !== this.last; // a new chapter, by whatever way the music came to it
    // A drop bursts as it begins. A loop on its first beats does not burst again within two seconds: it would strobe
    const begins = s.chapter === 'drop' && s.beatsIn < 1 && (turned || s.beatsIn < this.lastIn - 0.01);
    this.last = s.chapter;
    this.lastIn = s.beatsIn;
    this.burst += db;
    this.flashed += dt;
    if (fresh) { this.burst = this.flashed = Infinity; }
    const bursts = begins && this.flashed > 2;
    if (bursts) this.burst = this.flashed = 0;
    if (fresh) {
      u.uDiskTime.value = Math.random() * 40;
      this.az = 1.66;
      this.heat = 0;
      u.uDust.value.set(0, 0, 0, 0);
      u.uBurst.value.set(0, 0, 0);
      u.uStream.value.set(0, 0, 0, 0);
      this.blow = 0;
      u.uGuest.value.set(0, 0, 0, 0);
      u.uTwin.value.set(0, 0, 0, 0);
      u.uChirp.value.set(0, 0);
      u.uBig.value.w = 0;
      this.dark = 1;
      this.born = Infinity;
      if (s.chapter === 'intro') {
        // the story begins at its beginning: there is only a star
        const end = s.beatsLeft !== null ? s.beatsIn + s.beatsLeft : s.p > 0.02 ? s.beatsIn / s.p : 16;
        this.bornAt = novaBeat(s.beatsIn, Math.max(end, s.beatsIn + 2));
        this.born = s.beatsIn - this.bornAt;
        this.wait = -this.born;
      }
    } else if (this.born < 0) {
      // it explodes on its beat; if the music has moved on to another chapter, at once
      this.born = s.chapter === 'intro' ? Math.min(0, s.beatsIn - this.bornAt) : 0;
    } else this.born += db;
    if (this.born > 4096) this.born = Infinity;
    const g = this.born, star = g < 0;

    // ---- the chapter, and the glide to it ----
    const w = this.chapter(s, f.variant);
    const hard = s.chapter === 'drop';
    const c = this.cam;
    // the breath before a drop that is known: the hole takes the picture, and its light
    const breath = s.chapter === 'build' && s.toDrop !== null ? clamp01(1 - s.toDrop / 2.5) : 0;
    if (breath > 0) { w.dist = lerp(w.dist, 5, ease(breath)); w.tau = 0.5; w.elev = lerp(w.elev, 0.7, ease(breath)); w.crown *= 1 - breath; }
    if (fresh) { c.elev.set(w.elev); c.roll.set(w.roll); c.dist.set(Math.log(w.dist)); c.fov.set(w.fov); c.aim.set(w.aim); c.aimX.set(w.aimX); }
    if (bursts) { c.dist.set(Math.log(4.6)); c.elev.set(0.8); c.fov.set(84); c.dist.v = 1.5; } // out of its mouth
    c.elev.to(w.elev, dt, w.tau); c.roll.to(w.roll, dt, w.tau * 1.2); c.dist.to(Math.log(w.dist), dt, w.tau); c.fov.to(w.fov, dt, w.tau);
    c.aim.to(w.aim, dt, w.tau); c.aimX.to(w.aimX, dt, w.tau);
    const tau = hard ? 0.35 : s.chapter === 'peak' ? 0.8 : s.chapter === 'build' ? 0.7 : 2;
    const spin = this.glide('spin', w.spin, dt, hard ? 0.4 : 1.4, fresh);
    this.az -= spin * db * (1 + 0.8 * a.beat * int * (s.chapter === 'peak' ? 1 : 0));
    if (this.az < -Math.PI * 2) this.az += Math.PI * 2;
    this.heat = this.heat + (Math.min(1.5, a.bass * 0.6 + a.kick * 0.8 * int) - this.heat) * (1 - Math.exp(-dt / 0.1));

    // ---- its own move ----
    // How deep it has fallen into the hole. Everything it changes is a function of this frame's value laid over the
    // usual values, kept nowhere: exactly the usual picture at 0, and a change that runs backwards leaves the show
    // exactly where it would have been.
    const fall = fallOf(f);
    // How deep the camera is: smooth at both ends; on a drop it starts at its fastest (the hole bursts open on the
    // kick) and settles over the beat. When the story begins at its beginning there is no hole to come out of (and
    // none to fall into while there is only the star): the light alone goes, in three beats. Coming in there is no
    // darkness of its own at all: the page's hand-over brings the star, and its story is short
    // (a move that began under the star stays so to its end, also past the explosion). What the next move is, is settled
    // where no change of it can be seen: at rest, and when the scene was unseen
    if (fresh || unseen || fall <= 0) this.bare = star;
    const lightOnly = this.bare;
    const fk = lightOnly ? 0 : f.moment === 'drop' ? fall * fall : fall * fall * (3 - 2 * fall);
    // Everything it draws, and Buffer A's history, goes out over the last 30 % of the fall, as the shadow takes the
    // frame (and comes back on over the first 30 % of the way out: on a drop over about six frames, even at 174 BPM).
    // From this frame's fields alone, so a show brought back unseen with no enter() starts black, as its move says.
    const lx = fall <= 0 || (lightOnly && f.exit === 0) ? 0 : lightOnly ? clamp01(1 - (1 - fall) * Math.max(1, f.moveBeats) / 3) : Math.min(1, Math.max(0, (fall - 0.7) / 0.3));
    u.uLit.value = 1 - lx * lx * (3 - 2 * lx);

    // ---- the star, its collapse, the supernova ----
    const beat = a.beat * int;
    if (star) {
      const swell = ease(1 + (g + BIRTH.SHRINK) / Math.max(4, this.wait)); // 0..1 as its end comes near
      const shrink = ease((g + BIRTH.SHRINK) / (BIRTH.SHRINK - BIRTH.DARK));
      const R = lerp(lerp(3.0, 4.4, swell) * (1 + 0.035 * beat * (1 + 2 * swell)), 0.12, shrink);
      u.uStar.value.set(R, clamp01(0.75 * swell * swell + shrink), (this.wait + g) * 0.05);
      u.uMass.value = shrink * shrink;
      u.uDim.value = g > -BIRTH.DARK ? lerp(1, 0.25, ease(1 + g / BIRTH.DARK)) : 1;
    } else {
      u.uStar.value.set(0, 1, 0);
      u.uMass.value = 1;
      const dark = 1 - 0.985 * Math.pow(ease(breath), 3); // (it falls no faster than on the way to a drop: a loop round the drop's first beat would pump it)
      this.dark = bursts ? 1 : Math.min(this.dark + dt / 0.8, Math.max(this.dark - 3 * dt, dark));
      u.uDim.value = this.dark;
    }
    const young = g >= 0 && g < 40;
    u.uNova.value.set(young ? 2 + 70 * (1 - Math.exp(-g / 6.5)) : 1, young ? 3.4 * Math.exp(-g / 5) * (1 - ease((g - 10) / 10)) : 0, young ? 1.7 * Math.exp(-g / 1.0) : 0, clamp01(g / 9));

    // ---- the drop ----
    const d = s.chapter === 'drop' ? s.beatsIn : s.chapter === 'peak' ? 16 + s.beatsIn : Infinity; // beats since its first
    u.uBang.value = Math.max(young ? 3.5 * Math.exp(-g / 0.22) : 0, 2.6 * Math.exp(-this.burst / 0.25));
    const gone = Math.exp(-db / 0.35); // what the music calls off goes out over a beat, not in a frame
    const sparks = u.uBurst.value, was = sparks.x;
    if (d < 16) sparks.set(d, 2.0 * (1 - ease((d - 8) / 8)), 0.85);
    else if (sparks.z > 0) sparks.set(was + db, sparks.y * gone < 0.01 ? 0 : sparks.y * gone, sparks.y * gone < 0.01 ? 0 : sparks.z);
    else sparks.set(young ? g : 0, young ? 1.6 * (1 - ease((g - 8) / 8)) : 0, 0);
    u.uBurstWas.value = !fresh && sparks.x > was && sparks.x - was < 0.5 ? was : sparks.x; // (a jump of the deck is no flight)
    // APHEX across the picture: it lands on the first kick, stands through three bars, and the hole takes it
    if (d < 16) {
      const land = Math.exp(-this.burst / 0.35), k = Math.max(ease((d - 11.5) / 4), fk); // (and when the show leaves under it)
      u.uBig.value.set(0, 0, 0.72 * (1 + 0.5 * land + 0.05 * beat) * (1 - 0.35 * k), Math.min(1 - Math.max(ease((d - 14.6) / 1.2), ease((fk - 0.75) / 0.2)), bursts ? 0.5 : u.uBig.value.w + db * (this.burst < 1 ? 6 : 1)));
      u.uBigIn.value.set(k, a.kick * int);
    } else u.uBig.value.w = u.uBig.value.w * gone < 0.01 ? 0 : u.uBig.value.w * gone;
    // the picture rings: once at each explosion, then on every bar of the peak
    const ring = Math.min(young ? g : Infinity, d);
    if (ring < 10) u.uRipple.value.set(0.1 + ring * 0.42, 0.10 + 0.03 * ring, 0.055 * Math.exp(-ring / 2.6)); else u.uRipple.value.set(9, 1, 0);
    const bp = clamp01(a.barPhase);
    if (s.chapter === 'peak') u.uRipple2.value.set(0.12 + 1.3 * bp, 0.07, 0.010 * (1 - bp) * int); else u.uRipple2.value.set(9, 1, 0);

    // ---- the disk ----
    const G = (name: string, target: number): number => this.glide(name, target, dt, tau, fresh);
    // The reference's clock runs at 2 horizon radii a second; the room sets the pace
    const rush = G('rush', w.rush);
    const step = dt * 2 * (0.35 + 0.9 * int) * rush;
    u.uDiskTime.value += step;
    // Frame.t restarts with every visit, so this stays small; only a scene locked for hours wraps (one cut)
    if (u.uDiskTime.value > 20000) u.uDiskTime.value -= 20000;
    u.uReach.value = this.glide('reach', w.reach, dt, hard ? 0.5 : 2.4, fresh);
    u.uOuter.value = 20 + 5 * ease((u.uReach.value - 20) / 4);
    // The reference's iBrightmut is 1; 0.9 keeps the white-hot side from clipping in the white palettes
    u.uBright.value = (0.9 + 0.15 * this.heat) * G('bright', w.bright);
    const calm = 1 - int, voice = this.glide('voice', clamp01(s.vocal), dt, 0.25, fresh);
    u.uThin.value = 0.75 + 0.12 * a.bass + 0.1 * calm;
    u.uRingBoost.value = 7 * (1 + 0.35 * a.kick * int + 0.3 * a.dropFlash + 0.8 * voice);
    // Hotter when the room goes harder (temperature goes as the fourth root of DiskArgument)
    u.uDiskArg.value = DISK_ARG * (0.55 + 0.45 * int + 0.25 * this.heat) * G('hot', w.hot);
    u.uWave.value = 2 + (1 - Math.pow(1 - bp, 2)) * 18;
    u.uSweep.value = -1.6 + 3.2 * bp; // a glint runs along the inscription once a bar
    // The jets: out of the drop, on every kick of the peak, gone in a few seconds after
    // (deep in the hole the camera is on the axis, inside them: they come out with it as it pulls out)
    const jets = this.glide('jets', w.jets, dt, hard ? 0.25 : 1.6, fresh);
    u.uJet.value = jets < 0.004 ? 0 : 1.6 * jets * (0.65 + 0.6 * a.kick * int) * (1 - fk) * (1 - 0.6 * ease((c.elev.x - 0.5) / 0.4));
    u.uJetLen.value = 4 + 36 * Math.sqrt(clamp01(jets));
    u.uKnots.value = s.chapter === 'peak' || hard ? 1 : clamp01(jets * 2);
    u.uBeatAt.value = Math.max(0, a.beatIndex || 0) % 64 + a.beatPhase;
    u.uShafts.value = G('shafts', w.shafts) * (0.6 + 0.8 * a.kick * int);
    u.uNebula.value = G('nebula', w.nebula) * (1 + 0.25 * beat + 0.6 * voice);
    u.uKeep.value = Math.pow(G('keep', w.keep), Math.max(dt, 1 / 240) * 60); // a share for a frame of 1/60 s

    // ---- the sharp things ----
    u.uStarsLit.value.set((star ? 1.7 : 1.1) * (1 + 0.2 * beat), 0.15 + 0.35 * clamp01(a.high));
    const fallen = u.uDust.value.z + (0.05 + 0.03 * int) * rush * db;
    u.uDustWas.value.set(u.uDust.value.x, u.uDust.value.y, u.uDust.value.z);
    u.uDust.value.set(u.uDiskTime.value, u.uReach.value, fallen, G('fall', w.fall));
    if (fresh || u.uDust.value.x < u.uDustWas.value.x) u.uDustWas.value.set(u.uDust.value.x, u.uDust.value.y, fallen); // (the disk's clock wrapped)
    if (fallen > 1) { u.uDust.value.z -= 1; u.uDustWas.value.z -= 1; } // one whole way: nothing moves, and the shader's floats stay exact
    u.uDustLit.value = G('dust', w.dust) * (star ? 0 : 0.75 + 0.6 * beat);
    // the blast's push on the rocks: out and back, never faster than it goes by itself (a jump of the deck)
    const push = d < 40 ? 1.1 * (d / 2) * Math.exp(1 - d / 2) : 0;
    this.blow = Math.min(this.blow + 1.6 * db, Math.max(push, this.blow * gone < 0.002 ? 0 : this.blow * gone));
    u.uRocks.value.set(u.uDiskTime.value, G('rocks', w.rocks) * (star ? 0 : 1), this.blow, 0.25 + 0.6 * clamp01(w.hot - 0.8) + 0.5 * beat);
    // How far the build is: smoothed, and never backwards (a loop holds it); a jump far back begins it anew
    const building = s.chapter === 'build', anew = building && (turned || s.p < this.built - 0.3);
    if (building) {
      const p = clamp01(this.glide('built', clamp01(s.p), dt, 0.3, anew));
      this.built = anew ? p : Math.max(this.built, p);
    }
    const built = this.built;
    // Every second build brings another hole in place of the star: it spirals in, the two ring through space faster
    // and faster, and on the drop they are one
    const twin = s.chapter === 'build' && s.drops % 2 === 1;
    if (anew) u.uStreamAt.value = this.az + 2.4;
    if (twin) {
      const p = built, near = 1 - ease(p * 0.97), far = Math.min(1.9 + 8 * Math.pow(near, 0.8), 0.6 * Math.exp(c.dist.x)), az = u.uStreamAt.value - 1.6 - Math.PI * 2 * (0.8 * p + 2.7 * Math.pow(p, 3));
      u.uTwin.value.set(far * Math.cos(az), far * 0.22 * Math.sin(az * 0.8 + 1), far * Math.sin(az), 0.62 * ease(p / 0.08));
      u.uChirp.value.set(0.0085 * ease(p / 0.9) * (1 - breath), -az * 2);
    } else {
      u.uTwin.value.w = u.uTwin.value.w * gone < 0.02 ? 0 : u.uTwin.value.w * gone;
      u.uChirp.value.x = u.uChirp.value.x * gone < 1e-4 ? 0 : u.uChirp.value.x * gone;
    }
    // the star torn apart: a ball that comes in, drawn out from a third of the build on, wound round the hole to its end
    if (s.chapter === 'build' && !twin) {
      const p = built;
      const S = u.uStream.value, head = 0.12 + 0.93 * ease(p / 0.8), end = 0.10 + 0.20 * ease(p / 0.3);
      const g3 = streamPath(head, u.uStreamAt.value, this.tmp);
      u.uGuest.value.set(g3.x, g3.y, g3.z, 1.7 * ease(p / 0.06) * (1 - ease((p - 0.18) / 0.36)) * (1 + 0.04 * beat));
      u.uStreamWas.value.set(S.x, S.y, S.z);
      S.set(head, head - end, (anew ? 0 : S.z) + db * 0.03 * ease((p - 0.4) / 0.3), ease((p - 0.10) / 0.12) * lerp(1.2, 2.0, p) * (1 + 0.5 * beat));
      if (anew) u.uStreamWas.value.set(S.x, S.y, S.z);
    } else {
      const S = u.uStream.value;
      S.w = S.w * gone < 0.01 ? 0 : S.w * gone;
      u.uStreamWas.value.set(S.x, S.y, S.z);
      u.uGuest.value.w = u.uGuest.value.w * gone < 0.02 ? 0 : u.uGuest.value.w * gone;
    }

    // ---- the camera ----
    const fb = a.beatPhase;
    const shove = (1 - Math.pow(1 - fb, 3) - fb) * int + 0.5 * a.dropFlash;
    this.place(f.t, star ? 0 : shove, fk);
    // the shake moves the finished picture (moving the camera, the trails would smear the inscription)
    const shake = 0.009 * this.glide('shake', w.shake, dt, 0.4, fresh) * (1 - fk), t = f.t;
    u.uShake.value.set(shake * (Math.sin(t * 31) + 0.6 * Math.sin(t * 53 + 1)), shake * (Math.sin(t * 37 + 2) + 0.6 * Math.sin(t * 59 + 4)));
    u.uTanH.value = Math.tan(THREE.MathUtils.degToRad(c.fov.x + 0.8 * beat + 2 * a.dropFlash) / 2);
    // the streaks are as long as a frame of the show takes, whatever the display's rate
    u.uShutter.value = dt > 0 ? G('shutter', w.shutter) * Math.min(2, 1 / 60 / dt) : 0;
    // where the hole stands in the picture
    const z = -u.uCamPos.value.dot(u.uCamF.value), t2 = 2 * u.uTanH.value * z;
    u.uHoleAt.value.set(0.5 - u.uCamPos.value.dot(u.uCamR.value) / t2 * U.uRes.value.y / U.uRes.value.x, 0.5 - u.uCamPos.value.dot(u.uCamU.value) / t2);
    const lose = s.chapter === 'peak' || s.chapter === 'breakdown' ? 0.5 : 1.2;
    u.uVeil.value = clamp01(this.glide('veil', w.veil, dt, lose, fresh));
    if (u.uVeil.value < 0.002) u.uVeil.value = 0;
    u.uVeilLit.value = 0.6 + 0.4 * w.hot;
    this.crown(G('crown', w.crown) * (1 + 0.5 * voice), G('crownSize', w.crownSize), fk, clamp01(this.glide('taken', w.taken, dt, lose, fresh)));
    if (fresh) this.keepOld();
    // The room goes dark as the hole takes the picture, and each of its explosions is the room's
    stageLights.dark(1 - u.uLit.value * u.uDim.value);
    stageLights.flash(1.2 * Math.sqrt(Math.min(1, u.uBang.value / 2.6)) * u.uLit.value, f.colors.a);
    this.bloom = 0.08 + 0.08 * ease((u.uCamPos.value.length() - 9) / 14);
  }

  private keepOld(): void {
    const u = this.u, o = this.old;
    o.uOldPos.value.copy(u.uCamPos.value); o.uOldR.value.copy(u.uCamR.value); o.uOldU.value.copy(u.uCamU.value);
    o.uOldF.value.copy(u.uCamF.value); o.uOldTanH.value = u.uTanH.value;
  }

  /** fk: how deep its own move has fallen into the hole (0: exactly the usual camera). */
  private place(t: number, shove: number, fk: number): void {
    const u = this.u, L = this.cam;
    // The fall: the camera rises over the disk early (from over it, it never flies through it; from under it, in a
    // long breakdown, it comes up through it at the very start), spirals round the hole and closes in on it evenly to
    // the eye (the distance geometric in the fall). Each term is exact at fk = 0.
    const rise = 1 - Math.pow(1 - fk, 4);
    const elev0 = L.elev.x + 0.02 * Math.sin(t * 0.13);
    const elev = elev0 + (FALL.ELEV - elev0) * rise;
    const az = this.az + FALL.SPIRAL * fk;
    const far = Math.exp(L.dist.x), dist0 = far - shove * 0.6 * Math.min(1, far / 20);
    const dist = dist0 * Math.exp(fk * Math.log(FALL.END / dist0));
    const cp = u.uCamPos.value;
    cp.set(Math.cos(elev) * Math.cos(az), Math.sin(elev), Math.cos(elev) * Math.sin(az)).multiplyScalar(dist);
    // Aim: a little off the hole (side offset taken across the line of sight); the same angle as the camera
    // closes in, and on to the hole itself as it falls
    const ak = (dist / dist0) * (1 - fk);
    this.tmp.set(-Math.sin(az), 0, Math.cos(az));
    this.target.set(0, L.aim.x * ak, 0).addScaledVector(this.tmp, -L.aimX.x * ak);
    const F = u.uCamF.value.copy(this.target).sub(cp).normalize();
    const R = u.uCamR.value.crossVectors(F, this.worldUp).normalize();
    const U = u.uCamU.value.crossVectors(R, F).normalize();
    // Roll the camera last (the sign stays square to the disk)
    const roll = L.roll.x + 0.03 * Math.sin(t * 0.09);
    const c = Math.cos(roll), s = Math.sin(roll);
    this.tmp.copy(R).multiplyScalar(c).addScaledVector(U, s);
    U.multiplyScalar(c).addScaledVector(R, -s);
    R.copy(this.tmp);
  }

  /** The inscription: a sign straight behind the hole as the camera sees it, square to the disk's axis. */
  private crown(light: number, size: number, fk: number, taken: number): void {
    const u = this.u, dist = u.uCamPos.value.length();
    const N = u.uSignN.value.copy(u.uCamPos.value).negate().normalize();
    u.uSignC.value.copy(N).multiplyScalar(SIGN_DEPTH);
    const SR = u.uSignR.value.crossVectors(N, this.worldUp).normalize();
    u.uSignU.value.crossVectors(SR, N);
    const ds = dist + SIGN_DEPTH;
    const thetaE = Math.sqrt((2 * SIGN_DEPTH) / (dist * ds));
    // round the hole just outside its Einstein ring, and never cut by the picture's top edge (as the camera falls into
    // the hole it sweeps out past it: the camera falls through the ring)
    const room = 0.94 * Math.atan((1 - u.uHoleAt.value.y) * 2 * u.uTanH.value) / (1 + 0.25 * size);
    const mid = lerp(Math.min(1.32 * thetaE, Math.max(1.06 * thetaE, room)), 1.32 * thetaE, fk);
    u.uSignDs.value = ds;
    // Letters keep their own shape (height about 1.14 x width) with five across the arc
    // Taken, they sink onto the ring, are drawn out along it until the word lies all the way round, thin and bright, and
    // go out in its light. Given back, the same way round: the ring opens, and is the word again
    const sink = ease(taken / 0.7), out = ease((taken - 0.12) / 0.88), arc = size * Math.pow(Math.PI / size, out);
    u.uCrown.value.set(lerp(mid, 1.02 * thetaE, sink), mid * size * 0.25 * lerp(1, 0.16, ease((taken - 0.05) / 0.9)), arc, thetaE);
    // (from under the disk the letters are seen through its near side: more light, by where the camera stands)
    const under = ease(-u.uCamPos.value.y / dist / 0.12) * (1 - fk);
    const left = (1 - 0.5 * ease(taken / 0.5)) * (1 - ease((taken - 0.72) / 0.28)); // (drawn so thin it is all edge, and its edge is light: less of it)
    u.uSignGlow.value = light * left < 0.004 ? 0 : light * left * (1 + 1.4 * under);
  }
}

/** The black hole's show: the traced picture through the Shadertoy kit, and the sharp things over it. */
class BlackHoleScene extends ShadertoyScene {
  moves = MOVES;
  /** It tells its own story, and its drop is its own bang: the page keeps its own flash small. */
  story = { drop: 'own' as const };
  /** What it teases itself with over another scene. */
  hint = new BlackHoleHint();
  private trace = { value: null as THREE.Texture | null };
  private lit: Array<{ mesh: THREE.Mesh; on: () => boolean }> = [];

  constructor(private hole: Hole) {
    super({
      name: 'Black Hole',
      kind: 'both',
      bloom: 0.28,
      maxPixels: 1440 * 810, // the trace, filtered up
      common: COMMON,
      uniforms: Object.assign({ uNoise: { value: noiseTexture() } }, hole.u) as { [k: string]: THREE.IUniform },
      onFrame: function (f) { hole.update(f); },
      passes: [
        { id: 'A', glsl: BUF_A, channels: { 0: { source: 'A' } } },
        { id: 'image', glsl: IMAGE, channels: { 0: { source: 'A' } } },
      ],
    });
    const u = hole.u;
    const uniforms = Object.assign({ uTrace: this.trace, uRes: U.uRes, uTime: U.uTime, uColA: U.uColA, uColB: U.uColB, uColC: U.uColC, uSdf: U.uSdf },
      this.uniforms, hole.old) as { [k: string]: THREE.IUniform };
    const add = (mesh: THREE.Mesh, order: number, on: () => boolean): void => {
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.lit.push({ mesh, on });
    };
    const points = function (n: number, seed: number, vs: string, prep?: (s: Float32Array) => void): THREE.Mesh {
      const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(2, 2);
      g.index = q.index;
      g.setAttribute('position', q.getAttribute('position'));
      const s = seeds(n, seed);
      if (prep) prep(s);
      g.setAttribute('seed', new THREE.InstancedBufferAttribute(s, 4));
      g.instanceCount = n;
      return new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms, vertexShader: SEE + STREAK_VS + vs, fragmentShader: STREAK_FS,
        transparent: true, blending: THREE.AdditiveBlending, depthTest: true, depthWrite: false }));
    };
    const rocks = new THREE.InstancedBufferGeometry(), ico = new THREE.IcosahedronGeometry(1, 2);
    rocks.setAttribute('position', ico.getAttribute('position'));
    rocks.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds(260, 5), 4));
    rocks.instanceCount = 260;
    add(new THREE.Mesh(rocks, new THREE.ShaderMaterial({ uniforms, vertexShader: SEE + NOISE + ROCKS_VS, fragmentShader: SEE + COVER + NOISE + ROCKS_FS, transparent: true, depthTest: true, depthWrite: true })),
      1, function () { return u.uRocks.value.y > 0.001; });
    // the stars stand all round, in every direction alike
    add(points(18000, 11, STARS_VS, function (s) {
      for (let i = 0; i < s.length; i += 4) {
        const z = s[i] * 2 - 1, az = s[i + 1] * Math.PI * 2, r = Math.sqrt(1 - z * z);
        s[i] = r * Math.cos(az); s[i + 1] = z; s[i + 2] = r * Math.sin(az);
      }
    }), 2, function () { return true; });
    add(points(14000, 23, DUST_VS), 3, function () { return u.uDustLit.value > 0.001; });
    add(points(16000, 37, STREAM_VS), 4, function () { return u.uStream.value.w > 0.001; });
    add(points(6000, 41, SPARKS_VS), 5, function () { return u.uBurst.value.y > 0.001; });
    add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: NOISE + FRONT_FS,
      transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      depthTest: false, depthWrite: false })), 6, function () { return u.uBig.value.w > 0.001 || u.uBang.value > 0.001; });
  }

  update(f: Frame): void {
    super.update(f);
    const A = this.passes[0];
    this.trace.value = A.targets[A.latest].texture;
    this.lit.forEach(function (l) { l.mesh.visible = l.on(); });
    this.bloom = this.hole.bloom;
  }
}

export function blackHole(): Scene { return new BlackHoleScene(new Hole()); }
