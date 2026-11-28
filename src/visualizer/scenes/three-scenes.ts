// 3D scenes built from the extruded Aphex logo.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Frame, Kind, Scene, U } from '../scene';
import { logoGeometry, letterGeometries, logoPoints, LETTER_CENTERS } from '../logo';

export function persp(fov: number): THREE.PerspectiveCamera {
  return new THREE.PerspectiveCamera(fov, 16 / 9, 0.05, 400);
}

function ease(x: number): number { return x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x); }

export let envTex: THREE.Texture | null = null;
/** Shared studio reflection map for the metal materials (built once). */
export function initEnv(renderer: THREE.WebGLRenderer): void {
  const pm = new THREE.PMREMGenerator(renderer);
  envTex = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  pm.dispose();
}

export abstract class Base implements Scene {
  scene = new THREE.Scene();
  abstract camera: THREE.PerspectiveCamera;
  abstract name: string;
  abstract kind: Kind;
  abstract bloom: number;
  enter(): void { /* optional */ }
  abstract update(f: Frame): void;
  resize(w: number, h: number): void {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}

// ---------------------------------------------------------------------------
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
      color: 0xffffff, metalness: 1, roughness: 0.16, envMapIntensity: 0.55,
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

// ---------------------------------------------------------------------------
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

// ---------------------------------------------------------------------------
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

export const PARTICLE_FS = /* glsl */ `
varying vec3 vCol;
varying float vA;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d);
  if (r > 0.25) discard;
  float s = exp(-r * 14.0);
  gl_FragColor = vec4(vCol * s, 1.0);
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
    if (a.kick > 0.95) this.explode = Math.max(this.explode, 0.35 * a.intensity);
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

// ---------------------------------------------------------------------------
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

// ---------------------------------------------------------------------------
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
        color: 0xffffff, metalness: 0.9, roughness: 0.25, emissive: 0x000000, envMapIntensity: 0.5,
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

// ---------------------------------------------------------------------------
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
