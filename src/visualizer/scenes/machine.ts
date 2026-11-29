import * as THREE from 'three';
import { Frame, Kind } from '../scene';
import { logoGeometry } from '../logo';
import { Base, envTex, journey, mod, persp } from './kit';

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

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
