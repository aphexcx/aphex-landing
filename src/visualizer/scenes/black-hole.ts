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
// Added for the show: the camera's slow orbit and its looks, the beat (the disk's heat, brightness,
// thickness and spin, the photon ring, a wave each bar), the live palette, and the Aphex logo: an
// inscription round a vast sign hanging far behind the hole, which the hole's lens wraps round itself.
// Its own exit and entrance (a change of show): the camera falls into the hole, or comes back out of it.

import * as THREE from 'three';
import { Frame, Moves, Scene } from '../scene';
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
uniform vec4 uCrown;       // the inscription, in angles seen from the camera: middle radius, half height, half arc, Einstein radius
uniform float uSignDs;     // camera to sign distance
uniform float uSweep;
uniform float uJet;        // the jets' brightness (the reference's jet, switched on by the drop)
uniform float uJetLen;     // how far up the axis they reach (horizon radii)
uniform float uLit;        // its own move: 1 while it plays, 0 fallen into the hole (all it draws and Buffer A's history gone)

#define kPi 3.1415926535897932
const float iInterRadiusRs = 2.0;
const float iOuterRadiusRs = 20.0;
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
float PerlinNoiseCell(vec3 PosInt, vec3 PosFloat, float NextX) {
  float Sx = CubicInterpolate(PosFloat.x);
  float Sy = CubicInterpolate(PosFloat.y);
  float Sz = CubicInterpolate(PosFloat.z);
  const vec3 K = vec3(12.9898, 78.233, 213.765);
  float v000 = 2.0 * fract(sin(dot(vec3(PosInt.x, PosInt.y, PosInt.z), K)) * 43758.5453) - 1.0;
  float v100 = 2.0 * fract(sin(dot(vec3(NextX, PosInt.y, PosInt.z), K)) * 43758.5453) - 1.0;
  float v010 = 2.0 * fract(sin(dot(vec3(PosInt.x, PosInt.y + 1.0, PosInt.z), K)) * 43758.5453) - 1.0;
  float v110 = 2.0 * fract(sin(dot(vec3(NextX, PosInt.y + 1.0, PosInt.z), K)) * 43758.5453) - 1.0;
  float v001 = 2.0 * fract(sin(dot(vec3(PosInt.x, PosInt.y, PosInt.z + 1.0), K)) * 43758.5453) - 1.0;
  float v101 = 2.0 * fract(sin(dot(vec3(NextX, PosInt.y, PosInt.z + 1.0), K)) * 43758.5453) - 1.0;
  float v011 = 2.0 * fract(sin(dot(vec3(PosInt.x, PosInt.y + 1.0, PosInt.z + 1.0), K)) * 43758.5453) - 1.0;
  float v111 = 2.0 * fract(sin(dot(vec3(NextX, PosInt.y + 1.0, PosInt.z + 1.0), K)) * 43758.5453) - 1.0;
  return mix(mix(mix(v000, v100, Sx), mix(v010, v110, Sx), Sy),
             mix(mix(v001, v101, Sx), mix(v011, v111, Sx), Sy), Sz);
}
float PerlinNoise(vec3 Position) {
  vec3 PosInt = floor(Position);
  return PerlinNoiseCell(PosInt, fract(Position), PosInt.x + 1.0);
}
float InnerCloudNoise(vec2 PlanarPos, float Radius, float Height, float TimePhase) {
  float Turns = fract((-atanSafe(PlanarPos.y, PlanarPos.x) + (4.0 / 3.0) * TimePhase) / (2.0 * kPi));
  float NoiseAccumulator = 10.0;
  for (int i = 0; i < 4; i++) { // the reference sums 6; the two finest fall under a pixel here
    float Frequency = pow(3.0, float(i));
    float Period = floor(2.0 * kPi * 2.25 * Frequency + 0.5);
    vec3 Position = vec3(Turns * Period, Radius * Frequency, Height * Frequency);
    vec3 PosInt = floor(Position);
    if (PosInt.x >= Period) PosInt.x = 0.0;
    float NextX = PosInt.x + 1.0;
    if (NextX >= Period) NextX = 0.0;
    NoiseAccumulator *= 1.0 + 0.1 * PerlinNoiseCell(PosInt, fract(Position), NextX);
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
// The reference shows it only above an accretion rate of 1e-2 Eddington; here uJet (the drop, fading over about
// 6 s) sets its brightness and uJetLen how far it reaches before it fades.
vec4 JetColor(vec4 BaseColor, vec3 StartPos, vec3 EndPos, vec3 dir, inout float RayMarchPhase) {
  vec4 CurrentResult = BaseColor;
  const float InterRadius = iInterRadiusRs, OuterRadius = iOuterRadiusRs;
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
    vec4 AccumColor = Col * StepSize;
    // Outflow at 0.8 c along the axis, seen by the ray: its Doppler and gravitational shift
    float E_emit = 1.6666667 * (1.0 + 0.8 * dir.y * sign(PosY)) * inversesqrt(max(0.05, 1.0 - 1.0 / PosR));
    float FreqRatio = 1.0 / max(1e-6, E_emit);
    AccumColor.xyz *= DiskRgb(min(100000.0 * FreqRatio, 100000.0));
    AccumColor.xyz *= min(pow(FreqRatio, 2.0), 3.0) * uJet;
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
  const float InterRadius = iInterRadiusRs, OuterRadius = iOuterRadiusRs, Hopper = iHopper;
  float Thin = uThin;
  float MaxDiskHalfHeight = Thin + max(0.0, Hopper * OuterRadius) + 2.0;
  if (StartPos.y > MaxDiskHalfHeight && EndPos.y > MaxDiskHalfHeight) return BaseColor;
  if (StartPos.y < -MaxDiskHalfHeight && EndPos.y < -MaxDiskHalfHeight) return BaseColor;
  vec2 P0 = StartPos.xz, V = EndPos.xz - P0;
  float LenSq = dot(V, V);
  float t_closest = LenSq > 1e-8 ? clamp(-dot(P0, V) / LenSq, 0.0, 1.0) : 0.0;
  vec2 ClosestPoint = P0 + V * t_closest;
  if (dot(ClosestPoint, ClosestPoint) > (OuterRadius * 1.1) * (OuterRadius * 1.1)) return BaseColor;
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
    if (!(abs(PosY) < UnionBound && PosR < OuterRadius && PosR > InterRadius)) continue;
    float NoiseLevel = max(0.0, 2.0 - 0.6 * GeometricThin);
    float x = (PosR - InterRadius) / max(1e-6, OuterRadius - InterRadius);
    float a_param = max(1.0, (OuterRadius - InterRadius) / 10.0);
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
    float Density = DenAndThiFactor;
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
  float scan = 0.85 + 0.15 * sin(lp.y * 260.0);
  float sx = (lp.x - uSweep) * 4.0;
  float sweep = exp(-sx * sx);
  vec3 fill = mix(aphexColB, aphexColA, 0.3 + 0.4 * inner + 0.2 * sin(lp.x * 2.5 + iTime * 0.2));
  vec3 c = fill * L.x * (0.3 + 0.12 * inner) * scan;
  c += mix(aphexColA, vec3(1.0), 0.3) * rim * (0.5 + 0.2 * aphexBeat + 0.1 * aphexKick);
  c += mix(aphexColB, aphexColA, 0.5) * L.y * 0.07;
  c += aphexColA * sweep * (L.x * 0.22 + rim * 0.4) * (0.4 + 0.6 * aphexInt);
  return vec4(c, L.x);
}

// One ray from the camera through pixel fragCoord: what the reference's Buffer A holds before its blend
vec4 traceHole(vec2 fragCoord, float seed) {
  vec2 p = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
  vec3 rd = normalize(uCamF + (p.x * uCamR + p.y * uCamU) * (2.0 * uTanH));
  vec3 pos = uCamPos, vel = rd;
  vec3 hv = cross(pos, vel);
  float h2 = dot(hv, hv);
  // The photon runs back along the ray: its angular momentum about the spin axis
  float Pphi = -hv.y;
  vec4 Result = vec4(0.0);
  float RayMarchPhase = RandomStep(fragCoord / iResolution.xy, seed);
  float JetPhase = RayMarchPhase;
  float ThetaInShell = 0.0;
  bool captured = false;
  bool signDone = false;
  vec2 slp = vec2(9.0);
  float sA = 0.0;
  float r = length(pos);
  for (int i = 0; i < 150; i++) {
    float dt = r * mix(0.05, 0.12, smoothstep(3.0, 18.0, r));
    vec3 vh = vel - 1.5 * h2 * pos / pow(r, 5.0) * (0.5 * dt);
    vec3 np = pos + vh * dt;
    float nr = length(np);
    vel = vh - 1.5 * h2 * np / pow(nr, 5.0) * (0.5 * dt);
    if (nr < 1.6) {
      float drdl = (nr - r) / max(dt, 1e-9);
      ThetaInShell += dt / (0.5 * (r + nr)) / (1.0 + 1000.0 * drdl * drdl);
    }
    Result = DiskColor(Result, pos, np, normalize(vel), Pphi, ThetaInShell, RayMarchPhase);
    if (uJet > 0.002) Result = JetColor(Result, pos, np, normalize(vel), JetPhase);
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
    if (r < 1.0) { captured = true; break; }
    if (r > 48.0 && dot(pos, vel) > 0.0) break;
    if (Result.a > 0.99) break;
  }
  if (r < 1.6) captured = true;
  vec3 d = normalize(vel);
  if (!signDone && !captured) {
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
  if (signDone) {
    vec4 s = inscription(slp, lod);
    FinalColor.rgb += s.rgb * (1.0 - 0.8 * sA); // it glows through the disk's thin outer haze
    FinalColor.a += s.a * (1.0 - FinalColor.a) * 0.9;
  }
  if (!captured) {
    vec4 Bg = vec4(stars(d), 1.0);
    float invA = max(0.0, 1.0 - FinalColor.a);
    FinalColor += 0.9999 * Bg * vec4(invA, pow(invA, 1.6), pow(invA, 2.5), 1.0);
  }
  // its own move: everything traced (the disk, the jets, APHEX, the stars) goes out as it falls in
  return ApplyToneMapping(FinalColor * uLit, 1.0);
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
  fragColor = clamp(mix(prev, c, 1.0 - 0.5 * uLit), 0.0, 64.0);
}`;

// Image, as the reference's: its tone curve (its warm/cool channel split is left to the live palette)
const IMAGE = String.raw`
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec3 color = texelFetch(iChannel0, ivec2(fragCoord), 0).rgb; // the drop's flash is the page's; the jets are ours
  color = pow(color, vec3(1.5));
  color = color / (1.0 + color);
  color = pow(color, vec3(1.0 / 1.5));
  color = color * color * (3.0 - 2.0 * color);
  color = pow(color, vec3(1.2));
  color = clamp(color * 1.01, 0.0, 1.0);
  color = pow(color, vec3(0.7 / 2.2));
  fragColor = vec4(color, 1.0);
}`;

function smooth(cur: number, target: number, dt: number, tau: number): number {
  return cur + (target - cur) * (1 - Math.exp(-dt / tau));
}

/** One look of the scene. Every second phrase glides to the next. */
interface Look {
  elev: number;   // camera height above the disk plane (radians)
  roll: number;   // horizon tilt (radians)
  dist: number;   // distance from the hole (horizon radii)
  fov: number;    // vertical field of view (degrees)
  aim: number;    // how far above the hole the camera looks (world units)
  aimX: number;   // and how far to the side
  arc: number;    // half the arc APHEX spans round the hole (radians)
  ring: number;   // the inscription's middle, in Einstein radii (out past the disk's lensed far side)
}
// Look 0 is the reference's own opening shot, tilted the same way but from above the disk: from below,
// the disk's near side would cross the inscription.
const LOOKS: Look[] = [
  { elev: 0.14, roll: 0.42, dist: 22.4, fov: 42, aim: 0.8, aimX: -0.6, arc: 1.0, ring: 1.32 },
  { elev: 0.10, roll: -0.28, dist: 24, fov: 42, aim: 1.0, aimX: 0.6, arc: 0.95, ring: 1.3 },
  { elev: 0.04, roll: 0.05, dist: 26, fov: 42, aim: 1.2, aimX: 0, arc: 1.05, ring: 1.25 },
  { elev: 0.26, roll: 0.16, dist: 25, fov: 42, aim: 1.0, aimX: -0.4, arc: 1.0, ring: 1.5 },
];

/** 16 orbits in 4096 beats, so the director's travel wrap (4096) never shows as a jump. */
const ORBIT_PER_BEAT = (Math.PI * 2 * 16) / 4096;
const SIGN_DEPTH = 18;  // how far behind the hole the sign hangs
// The reference's disk temperature for its settings (10^7 solar masses, accretion 5e-4 Eddington, spin 0.99)
const DISK_ARG = 1.0361e20;
const PEAK_T = 49222;

/**
 * Its own exit and entrance (transitions-interface.md): it swallows the picture. Leaving at a breakdown, the camera
 * falls into the hole: it rises over the disk, spirals in and dives down the axis; the shadow swells over the frame,
 * the disk's fire and the ring of APHEX sweep out past its edges, and the frame ends black (calm, for the fade).
 * Coming in, it comes back out of the dark (the fall played backwards): slow and vast at a breakdown, in three beats
 * at a return, and on a drop it bursts open on the kick (the cut lands on black, the hole throws the picture open
 * and settles over the beat, its jets coming out with it). At a phrase the set's zoom-through: into the hole's
 * middle and out of it (a fall to black in steady music would be a lull).
 */
export const MOVES: Moves = {
  exit: { break: { own: 8, under: 'fade' }, phrase: 'zoom-through' },
  arrive: { drop: { own: 1, under: 'cut' }, break: { own: 12, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'zoom-through' },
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
  return !f.own ? 0 : Math.min(1, Math.max(0, f.exit > 0 ? f.exit : 1 - f.arrive));
}

/** The scene's own state: the camera, the beat-driven disk, the inscription. Drives the kit's uniforms. */
export class Hole {
  u = {
    uCamPos: { value: new THREE.Vector3() }, uCamR: { value: new THREE.Vector3() }, uCamU: { value: new THREE.Vector3() },
    uCamF: { value: new THREE.Vector3() }, uTanH: { value: 0.38 },
    uDiskTime: { value: 0 }, uBright: { value: 1 }, uThin: { value: 0.75 }, uRingBoost: { value: 7 },
    uDiskArg: { value: DISK_ARG }, uPeakT: { value: PEAK_T }, uWave: { value: 0 }, uPalMix: { value: 0.75 },
    uSignC: { value: new THREE.Vector3() }, uSignR: { value: new THREE.Vector3() }, uSignU: { value: new THREE.Vector3() },
    uSignN: { value: new THREE.Vector3() }, uCrown: { value: new THREE.Vector4(0.24, 0.06, 1, 0.18) },
    uSignDs: { value: 40 }, uSweep: { value: -3 }, uJet: { value: 0 }, uJetLen: { value: 6 }, uLit: { value: 1 },
  };
  private look: Look = { ...LOOKS[0] };
  private calm = 1;
  private heat = 0;
  private blast = 0; // the jets' envelope: 1 at a drop, gone in about 6 s
  private lastT = Infinity;
  private orbit0 = 1.66;
  private target = new THREE.Vector3();
  private worldUp = new THREE.Vector3(0, 1, 0);
  private tmp = new THREE.Vector3();

  constructor() { this.place(this.look, this.orbit0, 0, 0, 0); }

  update(f: Frame): void {
    const a = f.audio;
    if (f.t < this.lastT) { this.u.uDiskTime.value = Math.random() * 40; this.blast = 0; } // a fresh entry
    this.lastT = f.t;
    const dt = Math.min(Math.max(f.dt, 0), 0.1);
    const int = Math.max(0, Math.min(1, a.intensity));
    const n = LOOKS.length;
    const want = LOOKS[((Math.floor(f.variant / 2) % n) + n) % n];
    const glide = 2.5 + 3 * this.calm;
    const L = this.look;
    L.elev = smooth(L.elev, want.elev, dt, glide);
    L.roll = smooth(L.roll, want.roll, dt, glide);
    L.dist = smooth(L.dist, want.dist, dt, glide);
    L.fov = smooth(L.fov, want.fov, dt, glide);
    L.aim = smooth(L.aim, want.aim, dt, glide);
    L.aimX = smooth(L.aimX, want.aimX, dt, glide);
    L.arc = smooth(L.arc, want.arc, dt, glide);
    L.ring = smooth(L.ring, want.ring, dt, glide);
    this.calm = smooth(this.calm, a.breakdown ? 1 : 1 - int, dt, 1.5);
    this.heat = smooth(this.heat, Math.min(1.5, a.bass * 0.6 + a.kick * 0.8 * int), dt, 0.1);
    const u = this.u;
    // Its own move: how deep it has fallen into the hole. Everything it changes below is a function of this
    // frame's value laid over the usual values, kept nowhere: exactly the usual picture at 0, and a change that
    // runs backwards leaves the show exactly where it would have been.
    const fall = fallOf(f);
    // How deep the camera is: smooth at both ends; on a drop it starts at its fastest (the hole bursts open on the
    // kick) and settles over the beat
    const fk = f.moment === 'drop' ? fall * fall : fall * fall * (3 - 2 * fall);
    // Everything it draws, and Buffer A's history, goes out over the last 30 % of the fall, as the shadow takes the
    // frame (and comes back on over the first 30 % of the way out: on a drop over about six frames, even at 174 BPM).
    // From this frame's fields alone, so a show brought back unseen with no enter() starts black, as its move says.
    const lx = Math.min(1, Math.max(0, (fall - 0.7) / 0.3));
    u.uLit.value = 1 - lx * lx * (3 - 2 * lx);
    // The reference's clock runs at 2 horizon radii a second; the room sets the pace
    u.uDiskTime.value += dt * 2 * (0.35 + 0.9 * int);
    // Frame.t restarts with every visit, so this stays small; only a scene locked for hours wraps (one cut)
    if (u.uDiskTime.value > 20000) u.uDiskTime.value -= 20000;
    // The reference's iBrightmut is 1; 0.9 keeps the white-hot side from clipping in the white palettes
    u.uBright.value = 0.9 + 0.15 * this.heat;
    u.uThin.value = 0.75 + 0.12 * a.bass + 0.1 * this.calm;
    u.uRingBoost.value = 7 * (1 + 0.35 * a.kick * int + 0.3 * a.dropFlash);
    // Hotter when the room goes harder (temperature goes as the fourth root of DiskArgument)
    u.uDiskArg.value = DISK_ARG * (0.55 + 0.45 * int + 0.25 * this.heat);
    const bp = Math.max(0, Math.min(1, a.barPhase));
    u.uWave.value = 2 + (1 - Math.pow(1 - bp, 2)) * 18;
    // A glint runs along the inscription once a bar
    u.uSweep.value = -1.6 + 3.2 * bp;
    // The jets: a blast on the drop (when this scene comes in as a peak scene), gone in about 6 s
    if (a.onDrop) this.blast = 1;
    this.blast = this.blast < 0.005 ? 0 : this.blast * Math.exp(-dt / 2.2);
    // (deep in the hole the camera is on the axis, inside the jets: they come out with it as it pulls out)
    u.uJet.value = 2.2 * this.blast * (1 - fk);
    u.uJetLen.value = 4 + 36 * Math.sqrt(this.blast);
    const fb = a.beatPhase;
    const shove = (1 - Math.pow(1 - fb, 3) - fb) * int;
    this.place(L, f.travel * ORBIT_PER_BEAT + this.orbit0, f.t, shove + 0.5 * a.dropFlash, fk);
    u.uTanH.value = Math.tan(THREE.MathUtils.degToRad(L.fov + 4 * this.calm + 0.8 * a.beat * int + 2 * a.dropFlash) / 2);
  }

  /** fk: how deep its own move has fallen into the hole (0: exactly the usual camera). */
  private place(L: Look, az0: number, t: number, shove: number, fk: number): void {
    const u = this.u;
    // The fall: the camera rises over the disk early (so it never flies through it), spirals round the hole and
    // closes in on it evenly to the eye (the distance geometric in the fall). Each term is exact at fk = 0.
    const rise = 1 - Math.pow(1 - fk, 4);
    const elev0 = L.elev + 0.03 * Math.sin(t * 0.13);
    const elev = elev0 + (FALL.ELEV - elev0) * rise;
    const az = az0 + FALL.SPIRAL * fk;
    const dist0 = L.dist * (1 + 0.15 * this.calm) - shove * 0.6;
    const dist = dist0 * Math.exp(fk * Math.log(FALL.END / dist0));
    const cp = u.uCamPos.value;
    cp.set(Math.cos(elev) * Math.cos(az), Math.sin(elev), Math.cos(elev) * Math.sin(az)).multiplyScalar(dist);
    // Aim: a little off the hole (side offset taken across the line of sight); the same angle as the camera
    // closes in, and on to the hole itself as it falls
    const ak = (dist / dist0) * (1 - fk);
    this.tmp.set(-Math.sin(az), 0, Math.cos(az));
    this.target.set(0, L.aim * ak, 0).addScaledVector(this.tmp, -L.aimX * ak);
    const F = u.uCamF.value.copy(this.target).sub(cp).normalize();
    const R = u.uCamR.value.crossVectors(F, this.worldUp).normalize();
    const U = u.uCamU.value.crossVectors(R, F).normalize();
    // The sign hangs straight behind the hole as the camera sees it, square to the disk's axis
    const N = u.uSignN.value.copy(cp).negate().normalize();
    u.uSignC.value.copy(N).multiplyScalar(SIGN_DEPTH);
    const SR = u.uSignR.value.crossVectors(N, this.worldUp).normalize();
    u.uSignU.value.crossVectors(SR, N);
    const ds = dist + SIGN_DEPTH;
    const thetaE = Math.sqrt((2 * SIGN_DEPTH) / (dist * ds));
    const mid = L.ring * thetaE;
    u.uSignDs.value = ds;
    // Letters keep their own shape (height about 1.14 x width) with five across the arc
    u.uCrown.value.set(mid, mid * L.arc * 0.25, L.arc, thetaE);
    // Roll the camera last (the sign stays square to the disk)
    const roll = L.roll + 0.03 * Math.sin(t * 0.09);
    const c = Math.cos(roll), s = Math.sin(roll);
    this.tmp.copy(R).multiplyScalar(c).addScaledVector(U, s);
    U.multiplyScalar(c).addScaledVector(R, -s);
    R.copy(this.tmp);
  }
}

export function blackHole(): Scene {
  const hole = new Hole();
  const s: Scene = new ShadertoyScene({
    name: 'Black Hole',
    kind: 'both',
    bloom: 0.28,
    maxPixels: 960 * 540, // a 960x540 trace, filtered up: 8.8 ms a frame at 1920x1080 on an M2 Max
    common: COMMON,
    uniforms: hole.u,
    onFrame: function (f) { hole.update(f); },
    passes: [
      { id: 'A', glsl: BUF_A, channels: { 0: { source: 'A' } } },
      { id: 'image', glsl: IMAGE, channels: { 0: { source: 'A' } } },
    ],
  });
  s.moves = MOVES;
  return s;
}
