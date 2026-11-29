import * as THREE from 'three';
import { Frame, Kind } from '../scene';
import { logoGeometry } from '../logo';
import { Base, persp } from './kit';

/** Neon wireframe logos trailing each other like a light echo. */
export class WireEcho extends Base {
  name = 'Neon Echo';
  kind: Kind = 'break';
  bloom = 1.3;
  camera = persp(45);
  private copies: THREE.LineSegments[] = [];
  private mats: THREE.LineBasicMaterial[] = [];
  private solid: THREE.Mesh;
  private hist: { rx: number; ry: number; rz: number; s: number }[] = [];

  constructor() {
    super();
    const geo = logoGeometry({ depth: 0.6, bevel: 0 });
    const edges = new THREE.EdgesGeometry(geo, 20);
    const N = 22;
    for (let i = 0; i < N; i++) {
      const m = new THREE.LineBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const l = new THREE.LineSegments(edges, m);
      this.copies.push(l);
      this.mats.push(m);
      this.scene.add(l);
    }
    this.solid = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x000000 }));
    this.solid.scale.setScalar(0.995);
    this.scene.add(this.solid);
    for (let i = 0; i < 240; i++) this.hist.push({ rx: 0, ry: 0, rz: 0, s: 1 });
  }

  update(f: Frame): void {
    const a = f.audio;
    const t = f.t;
    const v = f.variant % 3;
    // Head motion; copies replay it with a delay (ring buffer of poses)
    const head = this.hist.pop()!;
    head.rx = Math.sin(t * 0.5) * (v === 1 ? 0.45 : 0.25) + a.beat * a.intensity * 0.05;
    head.ry = Math.sin(t * 0.33) * (v === 2 ? 0.8 : 0.5);
    head.rz = Math.sin(t * 0.31) * 0.25;
    head.s = 1 + a.beat * a.intensity * 0.06;
    this.hist.unshift(head);
    const cols = [f.colors.a, f.colors.b, f.colors.c];
    const N = this.copies.length;
    for (let i = 0; i < N; i++) {
      const pose = this.hist[Math.min(this.hist.length - 1, i * 3)];
      const c = this.copies[i];
      c.rotation.set(pose.rx, pose.ry, pose.rz);
      c.scale.setScalar(pose.s);
      c.position.z = 2 - i * 0.9;
      const k = i / N;
      const m = this.mats[i];
      const ci = Math.floor(k * 3);
      m.color.copy(cols[Math.min(2, ci)]).lerp(cols[Math.min(2, ci + 1)], k * 3 - ci);
      m.opacity = Math.pow(1 - k, 1.3) * (0.7 + 0.9 * a.beat * a.intensity * (i === 0 ? 1.4 : 1));
    }
    this.solid.rotation.copy(this.copies[0].rotation);
    this.solid.position.z = 2;
    this.solid.scale.copy(this.copies[0].scale).multiplyScalar(0.995);
    const d = 12.5;
    this.camera.position.set(Math.sin(t * 0.09) * 2, Math.cos(t * 0.13) * 1.2, d);
    this.camera.lookAt(0, 0, 0);
  }
}
