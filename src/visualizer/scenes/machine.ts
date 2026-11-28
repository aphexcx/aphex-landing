// Tunnel journeys with the logo hanging in the middle while the camera
// zooms endlessly forward: glowing-panel machinery and neon octagon frames.

import * as THREE from 'three';
import { Frame, Kind, U } from '../scene';
import { logoGeometry } from '../logo';
import { Base, envTex, PARTICLE_FS, persp } from './three-scenes';

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Distance travelled down the tunnel, with a shove on each beat. */
function journey(f: Frame): number {
  const fb = f.audio.beatPhase;
  return f.travel + (1 - Math.pow(1 - fb, 3) - fb) * Math.min(1, f.audio.intensity);
}

function mod(a: number, n: number): number { return ((a % n) + n) % n; }

// ---------------------------------------------------------------------------
/** A spiralling shaft of dark machine blocks with glowing panels; the logo floats ahead. */
export class Machine extends Base {
  name = 'Machine';
  kind: Kind = 'peak';
  bloom = 1.1;
  camera = persp(72);
  private readonly rings = 30;
  private readonly per = 14;
  private readonly spacing = 2.0;
  private housing: THREE.InstancedMesh;
  private panels: THREE.InstancedMesh;
  private logo: THREE.Mesh;
  private logoMat: THREE.MeshStandardMaterial;
  private housingMat: THREE.MeshStandardMaterial;
  private light = new THREE.PointLight(0xffffff, 40, 30, 1.4);
  private key = new THREE.PointLight(0xffffff, 60, 30, 1.4);
  private dummy = new THREE.Object3D();
  private col = new THREE.Color();
  private twistDir = 1;

  constructor() {
    super();
    const count = this.rings * this.per;
    this.housingMat = new THREE.MeshStandardMaterial({ color: 0x1a1d24, metalness: 0.95, roughness: 0.32, envMapIntensity: 0.35 });
    this.housing = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.housingMat, count);
    this.panels = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), count);
    [this.housing, this.panels].forEach((m) => {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      for (let i = 0; i < count; i++) m.setColorAt(i, this.col.setRGB(1, 1, 1));
      this.scene.add(m);
    });
    this.logoMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.28, envMapIntensity: 0.28 });
    this.logo = new THREE.Mesh(logoGeometry({ depth: 0.6, bevel: 0.05 }), this.logoMat);
    this.scene.add(this.logo);
    this.scene.fog = new THREE.FogExp2(0x000000, 0.04);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.2));
    this.scene.add(this.light);
    this.scene.add(this.key);
  }

  enter(): void {
    this.housingMat.envMap = envTex;
    this.logoMat.envMap = envTex;
    this.housingMat.needsUpdate = this.logoMat.needsUpdate = true;
    this.twistDir = Math.random() < 0.5 ? -1 : 1;
  }

  update(f: Frame): void {
    const a = f.audio;
    const pulse = a.beat * a.intensity;
    const travel = journey(f) * this.spacing * 0.5;
    const L = this.rings * this.spacing;
    let idx = 0;
    for (let r = 0; r < this.rings; r++) {
      const z = -mod(r * this.spacing - travel, L);
      const ringId = Math.floor((travel - r * this.spacing) / L) * this.rings + r;
      const twist = ringId * 0.16 * this.twistDir;
      const wave = Math.exp(-mod(ringId + a.beatIndex * 2, 8) * 0.8) * pulse;
      for (let k = 0; k < this.per; k++) {
        const h = hash(ringId * 31.7 + k * 7.3);
        const h2 = hash(ringId * 13.1 + k * 3.7 + 5);
        const ang = (k / this.per) * Math.PI * 2 + twist;
        const depth = 0.5 + h2 * 1.6;                 // how far the block reaches into the shaft
        const rad = 5.6 - depth * 0.5 + (h > 0.85 ? -0.8 : 0);
        const wide = 1.9 * (0.55 + 0.45 * h2);
        const gone = h < 0.12 ? 0.0001 : 1;
        const cx = Math.cos(ang), cy = Math.sin(ang);
        this.dummy.rotation.set(0, 0, ang + Math.PI / 2);
        this.dummy.position.set(cx * (rad + depth * 0.5 + 0.12), cy * (rad + depth * 0.5 + 0.12), z);
        this.dummy.scale.set(wide * gone, (depth + 0.2) * gone, this.spacing * 0.86 * gone);
        this.dummy.updateMatrix();
        this.housing.setMatrixAt(idx, this.dummy.matrix);
        // Glowing face on the inside of the block
        this.dummy.position.set(cx * rad, cy * rad, z);
        this.dummy.scale.set(wide * 0.82 * gone, 0.12 * gone, this.spacing * 0.7 * gone);
        this.dummy.updateMatrix();
        this.panels.setMatrixAt(idx, this.dummy.matrix);
        const lit = h2 > 0.35 ? 1 : 0.08;
        const flick = hash(ringId + k * 17 + a.beatIndex * 3.3) > 0.8 ? 1 : 0;
        this.col.copy(h > 0.5 ? f.colors.b : f.colors.c).lerp(f.colors.a, h2 * 0.35)
          .multiplyScalar(lit * (0.55 + wave * 2.2 + flick * pulse * 1.2));
        this.panels.setColorAt(idx, this.col);
        idx++;
      }
    }
    this.housing.instanceMatrix.needsUpdate = true;
    this.panels.instanceMatrix.needsUpdate = true;
    if (this.panels.instanceColor) this.panels.instanceColor.needsUpdate = true;

    const t = f.t;
    this.camera.position.set(Math.sin(t * 0.31) * 0.7, Math.cos(t * 0.23) * 0.5, 0);
    this.camera.rotation.set(Math.sin(t * 0.17) * 0.05, Math.sin(t * 0.13) * 0.06, t * 0.06 * this.twistDir + Math.sin(t * 0.21) * 0.3);
    this.camera.fov = 72 + 6 * pulse + 14 * a.dropFlash;
    this.camera.updateProjectionMatrix();
    // The logo hovers ahead in the middle of the shaft, level with the horizon
    this.logo.position.set(0, 0, -10.5 + pulse * 0.9);
    this.logo.rotation.set(Math.sin(t * 0.4) * 0.12, Math.sin(t * 0.3) * 0.3, this.camera.rotation.z + Math.sin(t * 0.25) * 0.08);
    this.logo.scale.setScalar(0.85);
    this.logoMat.emissive.copy(f.colors.a).multiplyScalar(0.3 + 0.3 * pulse + 0.6 * a.dropFlash);
    this.light.position.set(0, 0, -13); // behind the logo: lights the shaft, no glare on the logo face
    this.light.color.copy(f.colors.b);
    this.light.intensity = 14 + 30 * pulse;
    this.key.position.set(Math.sin(t) * 4, Math.cos(t * 0.8) * 4, -15);
    this.key.color.copy(f.colors.a);
    this.key.intensity = 8 + 10 * pulse;
  }
}

// ---------------------------------------------------------------------------
const SPARK_VS = /* glsl */ `
uniform float uTime, uTravel, uBeat, uInt, uSize;
uniform vec3 uColA, uColB;
attribute vec4 aRand;
varying vec3 vCol;
varying float vA;
void main() {
  vec3 p = position;
  p.z = -mod(-position.z + uTravel * (1.5 + aRand.x * 2.5) + uTime * (0.5 + aRand.y), 60.0);
  p.xy += vec2(sin(uTime * (0.5 + aRand.z) + aRand.w * 6.28), cos(uTime * (0.4 + aRand.x) + aRand.y * 6.28)) * 0.4;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.4 + aRand.w) / max(0.5, -mv.z);
  vCol = mix(uColB, uColA, aRand.z) * (0.5 + 1.2 * uBeat) * smoothstep(60.0, 40.0, -p.z);
  vA = 1.0;
}`;

/** Neon octagon frames and dark bulkheads rushing past; the logo fills the portal, sparks fly. */
export class Chamber extends Base {
  name = 'Chamber';
  kind: Kind = 'peak';
  bloom = 1.1;
  camera = persp(68);
  private readonly rings = 26;
  private readonly spacing = 2.6;
  private frames: THREE.InstancedMesh;
  private bulk: THREE.InstancedMesh;
  private lamps: THREE.InstancedMesh;
  private bulkMat: THREE.MeshStandardMaterial;
  private logo: THREE.Mesh;
  private logoMat: THREE.MeshStandardMaterial;
  private uSize = { value: 60 };
  private light = new THREE.PointLight(0xffffff, 60, 30, 1.4);
  private fill = new THREE.PointLight(0xffffff, 30, 40, 1.4);
  private dummy = new THREE.Object3D();
  private col = new THREE.Color();

  constructor() {
    super();
    // A torus with 8 segments around = an octagonal frame with a square section
    const frameGeo = new THREE.TorusGeometry(5.6, 0.09, 4, 8);
    const bulkGeo = new THREE.TorusGeometry(7.3, 1.25, 4, 8);
    this.frames = new THREE.InstancedMesh(frameGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), this.rings * 2);
    this.bulkMat = new THREE.MeshStandardMaterial({ color: 0x15120f, metalness: 0.9, roughness: 0.45, envMapIntensity: 0.12 });
    this.bulk = new THREE.InstancedMesh(bulkGeo, this.bulkMat, this.rings);
    this.lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 0.22, 0.5), new THREE.MeshBasicMaterial({ color: 0xffffff }), this.rings * 8);
    [this.frames, this.bulk, this.lamps].forEach((m) => {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      for (let i = 0; i < m.count; i++) m.setColorAt(i, this.col.setRGB(1, 1, 1));
      this.scene.add(m);
    });
    this.logoMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.3, envMapIntensity: 0.3 });
    this.logo = new THREE.Mesh(logoGeometry({ depth: 0.9, bevel: 0.06 }), this.logoMat);
    this.scene.add(this.logo);

    const n = 2500;
    const pos = new Float32Array(n * 3), rnd = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2, r = 0.8 + Math.random() * 4.5;
      pos[i * 3] = Math.cos(ang) * r; pos[i * 3 + 1] = Math.sin(ang) * r; pos[i * 3 + 2] = -Math.random() * 60;
      for (let k = 0; k < 4; k++) rnd[i * 4 + k] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aRand', new THREE.BufferAttribute(rnd, 4));
    const sparks = new THREE.Points(geo, new THREE.ShaderMaterial({
      uniforms: Object.assign({ uSize: this.uSize }, U),
      vertexShader: SPARK_VS, fragmentShader: PARTICLE_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    sparks.frustumCulled = false;
    this.scene.add(sparks);

    this.scene.fog = new THREE.FogExp2(0x000000, 0.06);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.04));
    this.scene.add(this.light);
    this.scene.add(this.fill);
  }

  enter(): void {
    this.bulkMat.envMap = envTex;
    this.logoMat.envMap = envTex;
    this.bulkMat.needsUpdate = this.logoMat.needsUpdate = true;
  }

  update(f: Frame): void {
    const a = f.audio;
    const pulse = a.beat * a.intensity;
    this.uSize.value = 60 * (window.innerHeight / 1080) * Math.max(1, window.devicePixelRatio || 1);
    const travel = journey(f) * this.spacing * 0.5;
    const L = this.rings * this.spacing;
    const oct = Math.PI / 8;
    for (let r = 0; r < this.rings; r++) {
      const z = -mod(r * this.spacing - travel, L);
      const ringId = Math.floor((travel - r * this.spacing) / L) * this.rings + r;
      const wave = Math.exp(-mod(ringId + a.beatIndex * 2, 8) * 0.7) * pulse;
      // Bulkhead
      this.dummy.position.set(0, 0, z);
      this.dummy.rotation.set(0, 0, oct);
      this.dummy.scale.set(1, 1, 1.3);
      this.dummy.updateMatrix();
      this.bulk.setMatrixAt(r, this.dummy.matrix);
      // Two neon frames per bay: a big one on the bulkhead, a smaller one between
      for (let j = 0; j < 2; j++) {
        this.dummy.position.set(0, 0, z + (j ? this.spacing * 0.5 : 0.0));
        this.dummy.scale.setScalar(j ? 0.84 : 1);
        this.dummy.updateMatrix();
        this.frames.setMatrixAt(r * 2 + j, this.dummy.matrix);
        const on = j === 0 ? 1 : (mod(ringId, 4) < 2 ? 1 : 0.25);
        this.col.copy(j ? f.colors.b : f.colors.a).multiplyScalar(on * (0.45 + wave * 1.0));
        this.frames.setColorAt(r * 2 + j, this.col);
      }
      // Lamps set into each bulkhead face
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * Math.PI * 2;
        this.dummy.position.set(Math.cos(ang) * 6.15, Math.sin(ang) * 6.15, z + 0.9);
        this.dummy.rotation.set(0, 0, ang + Math.PI / 2);
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        this.lamps.setMatrixAt(r * 8 + k, this.dummy.matrix);
        const on = mod(k + ringId + a.beatIndex, 4) === 0 ? 1 : 0.15;
        this.col.copy(f.colors.c).multiplyScalar(0.3 + on * (0.7 + 1.2 * pulse));
        this.lamps.setColorAt(r * 8 + k, this.col);
      }
    }
    [this.frames, this.bulk, this.lamps].forEach(function (m) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });

    const t = f.t;
    const v = f.variant % 3;
    this.camera.position.set(Math.sin(t * 0.27) * 1.0, Math.cos(t * 0.19) * 0.7, 0);
    this.camera.rotation.set(Math.sin(t * 0.15) * 0.07, Math.sin(t * 0.11) * 0.09, Math.sin(t * 0.09) * 0.5 + (v === 1 ? t * 0.08 : 0));
    this.camera.fov = 68 + 6 * pulse + 14 * a.dropFlash;
    this.camera.updateProjectionMatrix();
    // Big, tilted logo filling the portal, swaying like a hanging sign
    this.logo.position.set(0, 0, -9 + pulse * 0.8);
    this.logo.rotation.set(Math.sin(t * 0.33) * 0.2 - 0.08, Math.sin(t * 0.27) * 0.4, this.camera.rotation.z + Math.sin(t * 0.21) * 0.08);
    this.logo.scale.setScalar(0.95);
    this.logoMat.color.copy(f.colors.a).lerp(this.col.setRGB(1, 1, 1), 0.5);
    this.logoMat.emissive.copy(f.colors.a).multiplyScalar(0.3 + 0.3 * pulse + 0.6 * a.dropFlash);
    this.light.position.set(Math.sin(t * 0.9) * 4, Math.cos(t * 0.7) * 3, -12); // behind the logo
    this.light.color.copy(f.colors.a);
    this.light.intensity = 8 + 10 * pulse;
    this.fill.position.set(0, 0, -16);
    this.fill.color.copy(f.colors.b);
    this.fill.intensity = 3 + 5 * pulse;
  }
}
