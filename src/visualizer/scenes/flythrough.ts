import * as THREE from 'three';
import { Frame, Kind } from '../scene';
import { logoGeometry } from '../logo';
import { Base, persp } from './kit';

/** Flying through an endless corridor made of logos. */
export class Flythrough extends Base {
  name = 'Flythrough';
  kind: Kind = 'peak';
  bloom = 1.0;
  camera = persp(70);
  private mesh: THREE.InstancedMesh;
  private readonly perRing = 8;
  private readonly rings = 30;
  private readonly spacing = 3.2;
  private dummy = new THREE.Object3D();
  private col = new THREE.Color();
  private lightA = new THREE.PointLight(0xffffff, 40, 40, 1.5);
  private travel = 0;
  private layout = 0;

  constructor() {
    super();
    const geo = logoGeometry({ depth: 0.35, bevel: 0 });
    geo.scale(0.32, 0.32, 0.32);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.3, roughness: 0.5 });
    this.mesh = new THREE.InstancedMesh(geo, mat, this.perRing * this.rings + this.rings);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < this.mesh.count; i++) this.mesh.setColorAt(i, this.col.setRGB(1, 1, 1));
    this.scene.add(this.mesh);
    this.scene.fog = new THREE.FogExp2(0x000000, 0.028);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.35));
    const dir = new THREE.DirectionalLight(0xffffff, 1.2);
    dir.position.set(0, 0, 1);
    this.scene.add(dir);
    this.scene.add(this.lightA);
  }

  enter(): void {
    this.travel = 0;
    this.layout = Math.floor(Math.random() * 2);
  }

  update(f: Frame): void {
    const a = f.audio;
    // Speed follows the tempo; a push on every beat
    const push = Math.pow(1 - a.beatPhase, 3) * a.intensity;
    this.travel += f.dt * (a.bpm / 60) * this.spacing * (0.12 + 0.6 * a.intensity + push * 1.2);
    const L = this.rings * this.spacing;
    const cols = [f.colors.a, f.colors.b, f.colors.c];
    const layout = (this.layout + f.variant) % 2;
    let idx = 0;
    for (let r = 0; r < this.rings; r++) {
      const zRaw = r * this.spacing - this.travel;
      const z = -(((zRaw % L) + L) % L) - 1.0;    // always in front of the camera
      const ringId = Math.floor((this.travel - r * this.spacing) / L) * this.rings + r;
      const twist = ringId * 0.21 + f.t * 0.15;
      const dz = -z;
      const ringFlash = Math.exp(-Math.abs(((ringId + a.beatIndex) % 8)) * 0.9) * a.beat * a.intensity;
      for (let k = 0; k < this.perRing; k++) {
        const ang = (k / this.perRing) * Math.PI * 2 + twist;
        const rad = layout === 0 ? 3.6 : 3.0 + Math.sin(ang * 2 + f.t) * 0.8;
        this.dummy.position.set(Math.cos(ang) * rad, Math.sin(ang) * rad, z);
        this.dummy.rotation.set(0, 0, ang + Math.PI / 2);
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(idx, this.dummy.matrix);
        const c = cols[(((ringId + k) % 3) + 3) % 3];
        const fade = Math.min(1, dz / 6);
        this.col.copy(c).multiplyScalar((0.5 + ringFlash * 2) * fade);
        this.mesh.setColorAt(idx, this.col);
        idx++;
      }
      // Every few rings a big logo sits in the middle: we fly right through it
      const hero = ((ringId % 6) + 6) % 6 === 0;
      this.dummy.position.set(0, 0, z);
      this.dummy.rotation.set(0, 0, Math.sin(ringId) * 0.3);
      this.dummy.scale.setScalar(hero ? 4.5 : 0.0001);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(idx, this.dummy.matrix);
      this.col.copy(f.colors.a).multiplyScalar((0.7 + a.beat * 0.6) * Math.min(1, Math.max(0, (dz - 2) / 8)));
      this.mesh.setColorAt(idx, this.col);
      idx++;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.camera.position.set(Math.sin(f.t * 0.3) * 0.6, Math.cos(f.t * 0.23) * 0.4, 0);
    this.camera.rotation.set(0, 0, Math.sin(f.t * 0.12) * 0.4);
    this.lightA.position.set(0, 0, -4);
    this.lightA.color.copy(f.colors.b);
    this.lightA.intensity = 30 + 120 * a.beat * a.intensity;
  }
}
