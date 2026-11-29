import * as THREE from 'three';
import { Frame, Kind, U } from '../scene';
import { logoPoints } from '../logo';
import { Base, ease, PARTICLE_FS, persp } from './kit';

const PARTICLE_VS = /* glsl */ `
uniform float uTime, uBeat, uKick, uInt, uDrop, uMorph, uShapeA, uShapeB, uExplode, uSize;
uniform vec3 uColA, uColB, uColC;
attribute vec3 aLogo;
attribute vec4 aRand;
varying vec3 vCol;
varying float vA;

vec3 shape(float s, vec3 lp, vec4 r) {
  if (s < 0.5) return lp;
  if (s < 1.5) { // sphere
    float th = r.x * 6.2831853, ph = acos(2.0 * r.y - 1.0);
    return vec3(sin(ph) * cos(th), cos(ph), sin(ph) * sin(th)) * 3.2;
  }
  if (s < 2.5) { // torus
    float a = r.x * 6.2831853, b = r.y * 6.2831853;
    return vec3((3.2 + 0.9 * cos(b)) * cos(a), 0.9 * sin(b), (3.2 + 0.9 * cos(b)) * sin(a));
  }
  // wave field
  vec2 g = (r.xy - 0.5) * vec2(16.0, 9.0);
  return vec3(g.x, sin(g.x * 0.6 + uTime) * cos(g.y * 0.5 + uTime * 0.7) * 0.8, g.y);
}

void main() {
  vec3 a = shape(uShapeA, aLogo, aRand);
  vec3 b = shape(uShapeB, aLogo, aRand);
  float m = smoothstep(aRand.z * 0.4, 0.6 + aRand.z * 0.4, uMorph);
  vec3 p = mix(a, b, m);
  // Swirl + beat explosion outward from the centre
  vec3 dir = normalize(p + vec3(0.001, 0.002, 0.003) + (aRand.xyz - 0.5) * 0.8);
  float t = uTime * 0.6 + aRand.w * 6.2831853;
  p += vec3(sin(t + p.y), cos(t * 1.3 + p.x), sin(t * 0.7 + p.z)) * 0.05 * (1.0 + 3.0 * uInt);
  p += dir * (uExplode * (0.6 + aRand.w * 2.4) + uDrop * 4.0 * aRand.z);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.6 + aRand.y) / -mv.z;
  vec3 c = aRand.x < 0.5 ? mix(uColA, uColB, aRand.x * 2.0) : mix(uColB, uColC, aRand.x * 2.0 - 1.0);
  vCol = c * (0.55 + uBeat * 1.3 + uKick * 0.3);
  vA = 1.0;
}`;

/** The logo as a cloud of particles that bursts on kicks and morphs on phrases. */
export class Particles extends Base {
  name = 'Particles';
  kind: Kind = 'both';
  bloom = 0.8;
  camera = persp(50);
  private mat: THREE.ShaderMaterial;
  private uMorph = { value: 0 };
  private uShapeA = { value: 0 };
  private uShapeB = { value: 0 };
  private uExplode = { value: 0 };
  private uSize = { value: 40 };
  private explode = 0;
  private morphStart = -1;

  constructor() {
    super();
    const count = 60000;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('aLogo', new THREE.BufferAttribute(logoPoints(count), 3));
    const rnd = new Float32Array(count * 4);
    for (let i = 0; i < rnd.length; i++) rnd[i] = Math.random();
    geo.setAttribute('aRand', new THREE.BufferAttribute(rnd, 4));
    this.mat = new THREE.ShaderMaterial({
      uniforms: Object.assign({
        uMorph: this.uMorph, uShapeA: this.uShapeA, uShapeB: this.uShapeB,
        uExplode: this.uExplode, uSize: this.uSize,
      }, U),
      vertexShader: PARTICLE_VS,
      fragmentShader: PARTICLE_FS,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(geo, this.mat);
    pts.frustumCulled = false;
    this.scene.add(pts);
  }

  enter(): void {
    this.uShapeA.value = 0;
    this.uShapeB.value = 0;
    this.uMorph.value = 0;
    this.morphStart = -1;
  }

  update(f: Frame): void {
    const a = f.audio;
    this.uSize.value = 34 * (window.innerHeight / 1080) * Math.max(1, window.devicePixelRatio || 1);
    // Kicks blow the cloud apart a little; it springs back
    if (a.onKick) this.explode = Math.max(this.explode, 0.35 * a.intensity);
    this.explode *= Math.exp(-f.dt * 4);
    this.uExplode.value = this.explode + a.beat * a.intensity * 0.12;
    // Morph to another shape every other phrase (and back to the logo)
    if (a.onPhrase && this.morphStart < 0 && f.beats > 4) {
      const goingOut = this.uShapeB.value === 0;
      this.uShapeA.value = this.uShapeB.value;
      this.uShapeB.value = goingOut ? 1 + Math.floor(Math.random() * 3) : 0;
      this.uMorph.value = 0;
      this.morphStart = f.beats;
    }
    if (this.morphStart >= 0) {
      const k = (f.beats - this.morphStart) / 4; // morph over 4 beats
      this.uMorph.value = ease(k);
      if (k >= 1) {
        this.uShapeA.value = this.uShapeB.value;
        this.uMorph.value = 0;
        this.morphStart = -1;
      }
    }
    const t = f.t;
    const d = 11 - a.beat * a.intensity * 0.4;
    this.camera.position.set(Math.sin(t * 0.2) * d * 0.55, Math.sin(t * 0.13) * 2.5, d * (0.85 + 0.15 * Math.cos(t * 0.4)));
    this.camera.lookAt(0, 0, 0);
  }
}
