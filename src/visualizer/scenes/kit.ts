// What the scenes share: the base class, the camera, the reflection map and small helpers.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Frame, Kind, Scene } from '../scene';

export function persp(fov: number): THREE.PerspectiveCamera {
  return new THREE.PerspectiveCamera(fov, 16 / 9, 0.05, 400);
}

export function ease(x: number): number { return x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x); }

export let envTex: THREE.Texture | null = null;
/** The page's renderer, for scenes that render passes of their own (the Shadertoy kit). */
export let pageRenderer: THREE.WebGLRenderer | null = null;
/** Shared studio reflection map for the metal materials (built once). */
export function initEnv(renderer: THREE.WebGLRenderer): void {
  pageRenderer = renderer;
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

/** Distance travelled down the tunnel, with a shove on each beat. */
export function journey(f: Frame): number {
  const fb = f.audio.beatPhase;
  return f.travel + (1 - Math.pow(1 - fb, 3) - fb) * Math.min(1, f.audio.intensity);
}

export function mod(a: number, n: number): number { return ((a % n) + n) % n; }

export const P = 'vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;\n';
