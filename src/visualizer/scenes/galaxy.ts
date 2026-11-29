import * as THREE from 'three';
import { Frame, Kind, U } from '../scene';
import { logoGeometry } from '../logo';
import { Base, PARTICLE_FS, persp } from './kit';

const GALAXY_VS = /* glsl */ `
uniform float uTime, uTravel, uBeat, uInt, uDrop, uSize;
uniform vec3 uColA, uColB, uColC;
attribute vec4 aRand;
varying vec3 vCol;
void main() {
  vec3 p = position;
  float r = length(p.xz);
  // Differential rotation: the inner disc turns faster, like a real galaxy
  float ang = uTravel * 0.06 / (0.4 + r * 0.06) + uTime * 0.01;
  float c = cos(ang), s = sin(ang);
  p.xz = mat2(c, -s, s, c) * p.xz;
  p += normalize(p + 0.001) * uDrop * (2.0 + aRand.x * 10.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = 0.7 + 0.3 * sin(uTime * (1.0 + aRand.y * 3.0) + aRand.z * 6.28);
  gl_PointSize = uSize * (0.25 + aRand.w * aRand.w * 1.1) * (1.0 + uBeat * 0.6) / max(0.5, -mv.z);
  float k = clamp(r / 46.0, 0.0, 1.0);
  vec3 col = k < 0.35 ? mix(uColA, uColB, k / 0.35) : mix(uColB, uColC, (k - 0.35) / 0.65);
  vCol = mix(col, vec3(1.0), aRand.x * 0.25) * tw * (0.4 + 0.4 * uBeat + 0.1 * uInt) * smoothstep(3.0, 9.0, r);
}`;

/** A spiral galaxy with the logo blazing at its core; the camera spirals in, skims it and swings back out. */
export class Galaxy extends Base {
  name = 'Galaxy';
  kind: Kind = 'break';
  bloom = 1.2;
  camera = persp(60);
  private uSize = { value: 60 };
  private logo: THREE.Mesh;
  private logoMat: THREE.MeshBasicMaterial;
  private halo: THREE.Mesh;
  private haloMat: THREE.MeshBasicMaterial;
  private ring: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private col = new THREE.Color();
  private phase = 0;

  constructor() {
    super();
    const count = 110000;
    const pos = new Float32Array(count * 3);
    const rnd = new Float32Array(count * 4);
    const arms = 4;
    for (let i = 0; i < count; i++) {
      const bg = i % 9 === 0; // some stars form a surrounding halo
      let x: number, y: number, z: number;
      if (bg) {
        const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1), rr = 30 + Math.random() * 70;
        x = rr * Math.sin(ph) * Math.cos(th); y = rr * Math.cos(ph); z = rr * Math.sin(ph) * Math.sin(th);
      } else {
        const r = 2.5 + Math.pow(Math.random(), 1.6) * 44;
        const arm = Math.floor(Math.random() * arms) / arms * Math.PI * 2;
        const a = arm + r * 0.16 + (Math.random() - 0.5) * (0.9 - r * 0.008) * (Math.random() < 0.7 ? 0.5 : 1.6);
        const thick = (Math.random() - 0.5) * (Math.random() - 0.5) * 2;
        x = Math.cos(a) * r; z = Math.sin(a) * r; y = thick * (5 * Math.exp(-r * 0.05) + 0.8);
      }
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      for (let k = 0; k < 4; k++) rnd[i * 4 + k] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aRand', new THREE.BufferAttribute(rnd, 4));
    const mat = new THREE.ShaderMaterial({
      uniforms: Object.assign({ uSize: this.uSize }, U),
      vertexShader: GALAXY_VS, fragmentShader: PARTICLE_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const stars = new THREE.Points(geo, mat);
    stars.frustumCulled = false;
    this.scene.add(stars);

    this.logoMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.logo = new THREE.Mesh(logoGeometry({ depth: 0.5, bevel: 0.03 }), this.logoMat);
    this.logo.geometry.scale(1.5, 1.5, 1.5);
    this.scene.add(this.logo);
    this.haloMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.halo = new THREE.Mesh(new THREE.SphereGeometry(4.2, 32, 16), this.haloMat);
    this.halo.scale.set(2.2, 0.6, 0.6);
    this.scene.add(this.halo);

    // A belt of small logos orbiting the core
    const small = logoGeometry({ depth: 0.3, bevel: 0 });
    small.scale(0.22, 0.22, 0.22);
    this.ring = new THREE.InstancedMesh(small, new THREE.MeshBasicMaterial({ color: 0xffffff }), 64);
    this.ring.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ring.frustumCulled = false;
    for (let i = 0; i < 64; i++) this.ring.setColorAt(i, this.col.setRGB(1, 1, 1));
    this.scene.add(this.ring);
  }

  enter(): void { this.phase = Math.random() * 100; }

  update(f: Frame): void {
    const a = f.audio;
    this.uSize.value = 70 * (window.innerHeight / 1080) * Math.max(1, window.devicePixelRatio || 1);
    // Journey: one loop every 64 beats. Far and high above the disc, then
    // a dive along the arms to skim past the logo, and back out.
    const s = (f.travel + this.phase) / 64;
    const loop = 0.5 + 0.5 * Math.cos(s * Math.PI * 2);        // 1 far .. 0 near
    const r = 13 + 30 * loop * loop;
    const th = s * Math.PI * 2 * 1.5 + Math.sin(s * 3.1) * 0.5;
    const y = r * (0.12 + 0.5 * loop) * Math.sin(s * Math.PI * 2 * 0.5 + 0.6);
    this.camera.position.set(Math.sin(th) * r, y, Math.cos(th) * r);
    this.camera.up.set(Math.sin(f.t * 0.11) * 0.35, 1, 0).normalize();
    this.camera.lookAt(0, 0, 0);
    this.camera.fov = 55 + 14 * a.beat * a.intensity * (1 - loop) + 18 * a.dropFlash;
    this.camera.updateProjectionMatrix();
    // The logo turns to face the traveller (yaw only), so it always reads
    this.logo.rotation.y = Math.atan2(this.camera.position.x, this.camera.position.z);
    this.logo.rotation.x = -Math.atan2(y, r) * 0.6;
    this.logo.scale.setScalar(1 + 0.05 * a.beat * a.intensity);
    this.logoMat.color.copy(f.colors.a).multiplyScalar(0.75 + 0.7 * a.beat * a.intensity + 1.5 * a.dropFlash);
    this.halo.rotation.copy(this.logo.rotation);
    this.haloMat.color.copy(f.colors.b);
    this.haloMat.opacity = 0.012 + 0.02 * a.beat * a.intensity;
    const n = this.ring.count;
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + f.travel * 0.03;
      const rr = 13 + Math.sin(i * 2.4) * 2.5;
      this.dummy.position.set(Math.cos(ang) * rr, Math.sin(i * 1.7 + f.t * 0.3) * 1.2, Math.sin(ang) * rr);
      this.dummy.rotation.set(Math.sin(i + f.t * 0.4) * 0.5, -ang + Math.PI / 2 + f.t * 0.2 * ((i % 3) - 1), i);
      this.dummy.updateMatrix();
      this.ring.setMatrixAt(i, this.dummy.matrix);
      const lit = (i + a.beatIndex) % 8 === 0 ? 1 : 0;
      this.col.copy(i % 2 ? f.colors.b : f.colors.c).multiplyScalar(0.5 + 3 * lit * a.beat * a.intensity);
      this.ring.setColorAt(i, this.col);
    }
    this.ring.instanceMatrix.needsUpdate = true;
    if (this.ring.instanceColor) this.ring.instanceColor.needsUpdate = true;
  }
}
