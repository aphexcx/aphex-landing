import * as THREE from 'three';
import { Frame, Kind } from '../scene';
import { logoGeometry } from '../logo';
import { Base, envTex, persp } from './kit';

/** Chrome logo with orbiting colored lights and a laser fan behind it. */
export class Hero extends Base {
  name = 'Chrome';
  kind: Kind = 'both';
  bloom = 0.9;
  camera = persp(40);
  private logo: THREE.Mesh;
  private mat: THREE.MeshStandardMaterial;
  private lights: THREE.PointLight[] = [];
  private lasers: THREE.Mesh[] = [];
  private laserMat: THREE.MeshBasicMaterial[] = [];
  private laserGroup = new THREE.Group();
  private pattern = 0;

  constructor() {
    super();
    this.mat = new THREE.MeshStandardMaterial({
      color: 0xffffff, metalness: 1, roughness: 0.2, envMapIntensity: 0.4,
    });
    this.logo = new THREE.Mesh(logoGeometry({ depth: 0.7, bevel: 0.05 }), this.mat);
    this.scene.add(this.logo);
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xffffff, 30, 30, 1.6);
      this.lights.push(l);
      this.scene.add(l);
    }
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.08));
    const beamGeo = new THREE.PlaneGeometry(0.035, 60);
    beamGeo.translate(0, 30, 0);
    for (let i = 0; i < 28; i++) {
      const m = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide,
      });
      const beam = new THREE.Mesh(beamGeo, m);
      this.lasers.push(beam);
      this.laserMat.push(m);
      this.laserGroup.add(beam);
    }
    this.laserGroup.position.set(0, 0, -6);
    this.scene.add(this.laserGroup);
  }

  enter(): void {
    this.mat.envMap = envTex;
    this.mat.needsUpdate = true;
    this.pattern = Math.floor(Math.random() * 3);
  }

  update(f: Frame): void {
    const a = f.audio;
    const t = f.t;
    const v = f.variant % 4;
    // Camera: slow orbit; each phrase picks a different framing
    const yaw = Math.sin(t * 0.17) * 0.45 + (v === 1 ? 0.5 : v === 3 ? -0.5 : 0);
    const pitch = Math.sin(t * 0.11) * 0.15 + (v === 2 ? 0.35 : 0);
    const dist = (v === 2 ? 8.5 : 11.5) - a.beat * a.intensity * 0.5;
    this.camera.position.set(Math.sin(yaw) * dist, Math.sin(pitch) * dist, Math.cos(yaw) * dist);
    this.camera.lookAt(0, 0, 0);
    this.logo.rotation.y = Math.sin(t * 0.3) * 0.25;
    this.logo.rotation.x = Math.sin(t * 0.23) * 0.1;

    const cols = [f.colors.a, f.colors.b, f.colors.c];
    for (let i = 0; i < 3; i++) {
      const l = this.lights[i];
      const ph = t * (0.5 + i * 0.17) + i * 2.1;
      l.position.set(Math.sin(ph) * 6.5, Math.cos(ph * 1.3) * 2.5, 2.5 + Math.cos(ph) * 2);
      l.color.copy(cols[i]);
      l.intensity = 10 + 30 * a.beat * a.intensity + 30 * a.dropFlash;
    }
    // Lasers
    const n = this.lasers.length;
    const spin = t * 0.25 + a.beatPos * 0.0;
    for (let i = 0; i < n; i++) {
      const beam = this.lasers[i];
      const k = i / n;
      let ang: number;
      if (this.pattern === 0) ang = k * Math.PI * 2 + spin;                       // full sunburst
      else if (this.pattern === 1) ang = (k - 0.5) * 2.2 * Math.sin(t * 0.6) + Math.PI; // scissor fan up
      else ang = k * Math.PI * 2 - spin * 1.7 + Math.sin(t + k * 6) * 0.2;
      beam.rotation.z = ang;
      const on = (i + a.beatIndex) % 4 === 0 ? 1 : 0.35;
      this.laserMat[i].color.copy(cols[i % 3]);
      this.laserMat[i].opacity = (0.15 + 0.85 * a.beat * on) * Math.min(1, a.intensity + 0.2);
    }
    this.laserGroup.rotation.z = Math.sin(t * 0.1) * 0.3;
  }
}
