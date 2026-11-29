import * as THREE from 'three';
import { Frame, Kind } from '../scene';
import { letterGeometries, LETTER_CENTERS } from '../logo';
import { Base, ease, envTex, persp } from './kit';

/** The five letters as separate blocks: a chase on the beat, flips on the bar. */
export class Letters extends Base {
  name = 'Letters';
  kind: Kind = 'peak';
  bloom = 0.9;
  camera = persp(42);
  private letters: THREE.Mesh[] = [];
  private mats: THREE.MeshStandardMaterial[] = [];
  private pops = [0, 0, 0, 0, 0];
  private flipStart = [-99, -99, -99, -99, -99];
  private flipAxis = 0;
  private grid: THREE.GridHelper;
  private layoutFrom = 0;
  private layoutTo = 0;
  private layoutT = 1;
  private light = new THREE.PointLight(0xffffff, 60, 40, 1.5);
  private pa = new THREE.Vector3();
  private pb = new THREE.Vector3();

  constructor() {
    super();
    const geos = letterGeometries({ depth: 0.8, bevel: 0.04 });
    geos.forEach((g) => {
      const m = new THREE.MeshStandardMaterial({
        color: 0xffffff, metalness: 0.9, roughness: 0.25, emissive: 0x000000, envMapIntensity: 0.35,
      });
      const mesh = new THREE.Mesh(g, m);
      this.letters.push(mesh);
      this.mats.push(m);
      this.scene.add(mesh);
    });
    this.grid = new THREE.GridHelper(200, 100, 0xffffff, 0xffffff);
    this.grid.position.y = -2.2;
    const gm = this.grid.material as THREE.LineBasicMaterial;
    gm.transparent = true;
    gm.opacity = 0.25;
    this.scene.add(this.grid);
    this.scene.fog = new THREE.Fog(0x000000, 10, 60);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.15));
    this.scene.add(this.light);
  }

  enter(): void {
    this.mats.forEach(function (m) { m.envMap = envTex; m.needsUpdate = true; });
    this.layoutFrom = this.layoutTo = 0;
    this.layoutT = 1;
  }

  private place(layout: number, i: number, t: number, out: THREE.Vector3): void {
    if (layout === 0) out.set(LETTER_CENTERS[i] * 1.12, 0, 0);
    else if (layout === 1) {
      const ang = (i / 5) * Math.PI * 2 + t * 0.35;
      out.set(Math.sin(ang) * 4.2, 0, Math.cos(ang) * 4.2);
    } else out.set(LETTER_CENTERS[i] * 0.35, Math.sin(t + i) * 0.3, -i * 2.2 + 4.4);
  }

  update(f: Frame): void {
    const a = f.audio;
    const t = f.t;
    if (a.onPhrase && f.beats > 2) {
      this.layoutFrom = this.layoutTo;
      this.layoutTo = (this.layoutTo + 1 + Math.floor(Math.random() * 2)) % 3;
      this.layoutT = 0;
    }
    this.layoutT = Math.min(1, this.layoutT + f.dt * (a.bpm / 60) / 2);
    if (a.onBeat) {
      const li = ((a.beatIndex % 5) + 5) % 5;
      this.pops[li] = 1;
      if (a.onBar) {
        this.flipAxis = Math.floor(Math.random() * 2);
        for (let i = 0; i < 5; i++) this.flipStart[i] = f.beats + i * 0.18;
      }
    }
    const cols = [f.colors.a, f.colors.b, f.colors.c];
    const pa = this.pa, pb = this.pb;
    for (let i = 0; i < 5; i++) {
      this.pops[i] *= Math.exp(-f.dt * 5);
      const m = this.letters[i];
      this.place(this.layoutFrom, i, t, pa);
      this.place(this.layoutTo, i, t, pb);
      m.position.copy(pa).lerp(pb, ease(this.layoutT));
      m.position.z += this.pops[i] * 1.2 * a.intensity;
      const fk = ease((f.beats - this.flipStart[i]) / 1.0);
      const flip = fk * Math.PI * 2;
      m.rotation.set(this.flipAxis === 0 ? flip : 0, this.flipAxis === 1 ? flip : 0, 0);
      const mat = this.mats[i];
      mat.emissive.copy(cols[i % 3]).multiplyScalar(0.12 + this.pops[i] * 0.7 * a.intensity + a.dropFlash * 0.6);
      mat.color.copy(cols[(i + 1) % 3]).lerp(cols[0], 0.6);
    }
    const gm = this.grid.material as THREE.LineBasicMaterial;
    gm.color.copy(f.colors.b);
    gm.opacity = 0.3 + 0.4 * a.beat * a.intensity;
    this.grid.position.z = (f.travel * 0.5) % 2;
    this.light.color.copy(f.colors.a);
    this.light.position.set(Math.sin(t * 0.6) * 5, 3, 4);
    this.light.intensity = 14 + 24 * a.beat * a.intensity;
    const v = f.variant % 3;
    const yaw = Math.sin(t * 0.15) * 0.35 + (v === 1 ? 0.4 : 0);
    const dist = this.layoutTo === 1 ? 13 : 11;
    const h = v === 2 ? 3.5 : 1.0;
    this.camera.position.set(Math.sin(yaw) * dist, h + Math.sin(t * 0.2) * 0.5, Math.cos(yaw) * dist);
    this.camera.lookAt(0, 0, 0);
  }
}
