// The round room in 3D: draws a rig and lets the lights, the booth and the crowd's mark be dragged about. The camera, the
// handles and the dragging itself are three.js's own (OrbitControls, TransformControls); this file only says what may move.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { Pose } from './book';
import { Ceiling } from './ceiling';
import { Colour, DARK, lampColour, Light, lightOf, mean, screenColour } from './dmx';
import { Booth, Fixture, Kind, Profile, reach, Rig, STICK, upStick } from './rig';

export type View = 'above' | 'top' | 'crowd';
/** What the page hears: another thing was picked (null: none), one is being moved, and it was let go. */
export interface Heard { picked(id: string | null): void; moved(id: string, pose: Pose): void; dropped(): void }

/** What lies under the pointer, and whether that is its address, itself or only the space around it. */
interface Under { id: string; on: 'sign' | 'body' | 'near' }

const DEG = Math.PI / 180;

/** A light's three angles as a rotation: roll about its own way out, then pitch up, then yaw about the vertical. */
export function turnOf(p: { yaw: number; pitch: number; roll: number }, into = new THREE.Quaternion()): THREE.Quaternion {
  return into.setFromEuler(new THREE.Euler(-p.pitch * DEG, p.yaw * DEG, p.roll * DEG, 'YXZ'));
}
/** And back, to a tenth of a degree. Straight up or down, roll and yaw turn it the same way: then all of it is yaw. */
export function anglesOf(q: THREE.Quaternion): { yaw: number; pitch: number; roll: number } {
  const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
  if (Math.abs(e.x) > 89.9 * DEG) {
    const x = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    e.set(Math.sign(e.x) * 90 * DEG, Math.atan2(-x.z, x.x), 0);
  }
  const deg = function (v: number): number { return Math.round(v / DEG * 10) / 10 || 0; };
  return { yaw: deg(e.y), pitch: deg(-e.x), roll: deg(e.z) };
}

const SHELL = new THREE.MeshStandardMaterial({ color: 0x7d8698, roughness: 0.55, metalness: 0.1 });
const HEAD_REST = 45; // degrees up from the front, while nobody knows which channel tilts it
const TILT_AXIS = 0.2; // metres over the head's foot

/** Frees the shapes under `o` (all signs share one of three.js's own, which stays). */
function empty(o: THREE.Object3D): void { o.traverse(function (x) { const m = x as THREE.Mesh; if (m.geometry && !(x instanceof THREE.Sprite)) m.geometry.dispose(); }); }
function lens(r: number, m: THREE.Material): THREE.Mesh { return new THREE.Mesh(new THREE.CircleGeometry(r, 20), m); }

/** A picture that always faces the camera and is never hidden, painted on a canvas of 256 by 96. */
function plate(): { sprite: THREE.Sprite; g: CanvasRenderingContext2D; map: THREE.CanvasTexture } {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = 256; c.height = 96;
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, transparent: true, sizeAttenuation: false }));
  sprite.renderOrder = 10;
  return { sprite, g, map };
}
/** A word on such a plate, and round it an edge in a light's colour ('': none). The colour changes with every frame of the lamps, so the edge is a white picture of its own, and only its tint changes. */
function sign(): { sprite: THREE.Sprite; write(text: string, on: boolean): void; edge(colour: string): void; gone(): void } {
  const { sprite, g, map } = plate(), rim = plate();
  let shown = '';
  rim.sprite.center = sprite.center;
  rim.sprite.visible = false;
  rim.sprite.raycast = function () { /* the plate is what one presses */ };
  sprite.add(rim.sprite);
  return {
    sprite,
    edge: function (colour) { rim.sprite.visible = !!colour; if (colour) rim.sprite.material.color.set(colour); },
    gone: function () { map.dispose(); rim.map.dispose(); },
    write: function (text, on) {
      if (shown === text + on) return;
      shown = text + on;
      g.clearRect(0, 0, 256, 96); rim.g.clearRect(0, 0, 256, 96);
      g.font = '600 60px -apple-system, "Helvetica Neue", sans-serif';
      const w = Math.min(244, g.measureText(text).width + 44);
      g.fillStyle = on ? '#ffd166' : 'rgba(14,16,20,0.82)';
      g.beginPath(); g.roundRect(128 - w / 2, 8, w, 80, 20); g.fill();
      rim.g.strokeStyle = '#fff'; rim.g.lineWidth = 10;
      rim.g.beginPath(); rim.g.roundRect(128 - w / 2, 8, w, 80, 20); rim.g.stroke();
      g.fillStyle = on ? '#111' : '#f2f4f8';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, 128, 50, 236);
      // Only what is drawn: a sign has no empty edge that could be pressed.
      [map, rim.map].forEach(function (m) { m.repeat.set((w + 10) / 256, 90 / 96); m.offset.set((246 - w) / 512, 3 / 96); m.needsUpdate = true; });
      sprite.userData.size = [0.075 * (w + 10) / 256, 0.028 * 90 / 96];
    },
  };
}

/** The matt paint of the floor, the wall and the ceiling, which fill the picture: what every light gives them is worked out at the corners of their fine meshes and not at every pixel, where it would be half of what a draw costs. */
function paint(color: number, side: THREE.Side = THREE.FrontSide): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), diffuse: { value: new THREE.Color(color) } },
    lights: true, side,
    vertexShader: `
      #include <common>
      #include <lights_pars_begin>
      varying vec3 light;
      void main() {
        #include <beginnormal_vertex>
        #include <defaultnormal_vertex>
        vec3 n = normalize(transformedNormal);
        vec4 e = modelViewMatrix * vec4(position, 1.0);
        light = getAmbientLightIrradiance(ambientLightColor);
        #if NUM_HEMI_LIGHTS > 0
          for (int i = 0; i < NUM_HEMI_LIGHTS; i++) light += getHemisphereLightIrradiance(hemisphereLights[i], n);
        #endif
        #if NUM_SPOT_LIGHTS > 0
          for (int i = 0; i < NUM_SPOT_LIGHTS; i++) {
            IncidentLight l;
            getSpotLightInfo(spotLights[i], e.xyz, l);
            light += max(0.0, dot(n, l.direction)) * l.color;
          }
        #endif
        #if NUM_POINT_LIGHTS > 0
          for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
            IncidentLight l;
            getPointLightInfo(pointLights[i], e.xyz, l);
            light += max(0.0, dot(n, l.direction)) * l.color;
          }
        #endif
        gl_Position = projectionMatrix * e;
      }`,
    fragmentShader: `
      uniform vec3 diffuse;
      varying vec3 light;
      #include <common>
      void main() {
        gl_FragColor = vec4(diffuse * light * RECIPROCAL_PI, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Light in the air: as wide where it starts as what it comes out of, gone with the distance, soft at its edge, and only inside the room. */
function beam(wide: number, half: number, long: number, room: { value: THREE.Vector2 }): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const g = new THREE.CylinderGeometry(1, 1, long, 40, 24, true).translate(0, long / 2, 0).rotateX(Math.PI / 2), p = g.getAttribute('position'), n = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), more = z * Math.tan(half), rx = wide / 2 + more, ry = 0.02 + more;
    p.setXY(i, x * rx, y * ry);
    const v = new THREE.Vector3(x / rx, y / ry, 0).normalize();
    n.setXYZ(i, v.x, v.y, -Math.tan(half));
  }
  const m = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(0) }, reach: { value: long }, room },
    vertexShader: `
      varying vec3 at; varying float far; varying vec3 n; varying vec3 v;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0), e = viewMatrix * w;
        at = w.xyz; far = position.z; n = normalMatrix * normal; v = -e.xyz;
        gl_Position = projectionMatrix * e;
      }`,
    fragmentShader: `
      uniform vec3 color; uniform float reach; uniform vec2 room;
      varying vec3 at; varying float far; varying vec3 n; varying vec3 v;
      void main() {
        // Outside the room it adds nothing. (A discard would look the same and cost more.)
        float inside = step(length(at.xz), room.x) * step(at.y, room.y) * step(0.0, at.y);
        float edge = abs(dot(normalize(n + vec3(1e-5)), normalize(v)));
        float fade = 1.0 - far / reach;
        fade *= fade * inside * smoothstep(0.0, 0.7, room.y - at.y) * smoothstep(0.0, 0.2, room.x - length(at.xz));
        gl_FragColor = vec4(color * edge * edge * fade * 0.35, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.raycast = function () { /* light cannot be picked */ };
  return mesh;
}

/** The most sections a stick is drawn with. */
const MANY = 16;
/** What shines out of a stick: its sections one over the other and the glow round them, the same from every side: one face that turns about the stick to whoever looks. `c`: their colours from the foot up, `n` of them. */
function tube(): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const g = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0), colours: THREE.Vector3[] = [];
  for (let k = 0; k < MANY; k++) colours.push(new THREE.Vector3());
  const m = new THREE.ShaderMaterial({
    uniforms: { c: { value: colours }, n: { value: 1 }, ends: { value: new THREE.Vector2(STICK.foot, STICK.tall) } },
    vertexShader: `
      uniform vec2 ends;
      varying vec2 at;
      void main() {
        at = vec2(position.x * 0.3, mix(ends.x - 0.3, ends.y + 0.3, position.y));
        vec4 e = modelViewMatrix * vec4(0.0, at.y, 0.0, 1.0);
        vec3 side = cross((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, normalize(e.xyz));
        e.xyz += side / max(0.05, length(side)) * at.x - normalize(e.xyz) * 0.04; // (before its body, which else hides it)
        gl_Position = projectionMatrix * e;
      }`,
    fragmentShader: `
      uniform vec3 c[${MANY}]; uniform float n; uniform vec2 ends;
      varying vec2 at;
      void main() {
        float along = clamp((at.y - ends.x) / (ends.y - ends.x), 0.0, 0.9999) * n, past = max(0.0, max(ends.x - at.y, at.y - ends.y));
        vec3 own = vec3(0.0), round = vec3(0.0);
        for (int k = 0; k < ${MANY}; k++) {
          if (float(k) >= n) break;
          float d = (along - float(k) - 0.5) / n * (ends.y - ends.x);
          own += c[k] * step(abs(along - float(k) - 0.5), 0.5);
          round += c[k] * exp(-d * d / 0.012);
        }
        float r = length(vec2(at.x, past)), lamp = (1.0 - smoothstep(0.02, 0.026, abs(at.x))) * step(past, 0.0);
        float edge = smoothstep(0.3, 0.12, r);
        gl_FragColor = vec4(own * lamp * 1.8 + round * (0.4 * exp(-r / 0.03) + 0.1 * exp(-r / 0.1)) * edge, 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.raycast = function () { /* light cannot be picked */ };
  return mesh;
}

/** One light: its body, true to size, standing at its group's origin; what shines out of it; its address over it. */
class Lamp {
  readonly group = new THREE.Group();
  private name = sign();
  private body = new THREE.Group();
  private pan = new THREE.Group();
  private tilt = new THREE.Group();
  /** Where the light comes out, one for each of its sections. */
  private outlets: Array<{ part: THREE.Group; glass: THREE.MeshBasicMaterial; spot: THREE.SpotLight; air: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> }> = [];
  /** Of a stick, in place of those: its sections, and what it throws on the room. */
  private stick: { tube: ReturnType<typeof tube>; glow: THREE.PointLight } | null = null;
  /** Which end of a stick its first section is at (its profile's). */
  first: Profile['first'];
  private box: THREE.Box3;

  constructor(readonly kind: Kind, readonly length: number | undefined, private room: { value: THREE.Vector2 }) {
    const add = function (to: THREE.Object3D, g: THREE.BufferGeometry, x: number, y: number, z: number): void {
      const m = new THREE.Mesh(g, SHELL); m.position.set(x, y, z); to.add(m);
    };
    if (kind === 'stick') {
      add(this.body, new THREE.BoxGeometry(0.16, 0.015, 0.16), 0, 0.0075, 0);
      add(this.body, new THREE.CylinderGeometry(0.02, 0.02, STICK.tall, 16), 0, STICK.tall / 2, 0);
      const near = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, STICK.tall, 8), new THREE.MeshBasicMaterial({ visible: false }));
      near.position.y = STICK.tall / 2;
      this.stick = { tube: tube(), glow: new THREE.PointLight(0xffffff, 0, 0, 2) };
      this.stick.glow.position.y = 0.6 * STICK.tall;
      this.body.add(near, this.stick.tube, this.stick.glow);
      this.box = new THREE.Box3(new THREE.Vector3(-0.08, 0, -0.08), new THREE.Vector3(0.08, STICK.tall, 0.08));
    } else if (kind !== 'head') {
      const w = this.wide(), h = kind === 'bigbar' ? 0.1 : 0.075;
      add(this.body, new THREE.BoxGeometry(w, h, 0.09), 0, 0, 0.045);
      this.box = new THREE.Box3(new THREE.Vector3(-w / 2, -h / 2, 0), new THREE.Vector3(w / 2, h / 2, 0.09));
    } else {
      add(this.body, new THREE.CylinderGeometry(0.08, 0.095, 0.085, 28), 0, 0.0425, 0);
      add(this.pan, new THREE.CylinderGeometry(0.075, 0.075, 0.015, 28), 0, 0.0925, 0);
      const front = new THREE.Mesh(new THREE.PlaneGeometry(0.055, 0.03), new THREE.MeshBasicMaterial({ color: 0xff4a3d })); // its display: this side is its front
      front.position.set(0, 0.045, 0.0945); this.body.add(front);
      add(this.pan, new THREE.BoxGeometry(0.016, 0.14, 0.06), -0.083, 0.16, 0);
      add(this.pan, new THREE.BoxGeometry(0.016, 0.14, 0.06), 0.083, 0.16, 0);
      add(this.tilt, new THREE.CylinderGeometry(0.072, 0.055, 0.11, 28).rotateX(Math.PI / 2), 0, 0, 0);
      this.tilt.position.y = TILT_AXIS;
      this.pan.add(this.tilt); this.body.add(this.pan);
      this.box = new THREE.Box3(new THREE.Vector3(-0.095, 0, -0.095), new THREE.Vector3(0.095, 0.27, 0.095));
    }
    const hold = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hold.position.y = kind === 'head' ? 0.13 : 0;
    this.body.add(hold);
    this.group.add(this.body);
  }

  private wide(): number { return this.kind === 'bigbar' ? this.length! : this.kind === 'bar' ? 0.45 : 0.12; }

  /** Gives it `n` sections side by side, the first at its left as one sees who looks into it. */
  private open(n: number): void {
    this.outlets.forEach(function (o) { o.part.removeFromParent(); empty(o.part); o.spot.dispose(); });
    const w = this.wide() / n, head = this.kind === 'head', big = this.kind === 'bigbar', out = head ? this.tilt : this.body;
    this.outlets = [];
    for (let k = 0; k < n; k++) {
      const part = new THREE.Group(), glass = new THREE.MeshBasicMaterial();
      const eye = function (r: number, x: number, y: number, z: number): void { const l = lens(r, glass); l.position.set(x, y, z); part.add(l); };
      if (head) for (let i = 0; i < 7; i++) { const a = i * Math.PI / 3, r = i < 6 ? 0.045 : 0; eye(0.018, r * Math.cos(a), r * Math.sin(a), 0.0565); }
      else { const m = big ? Math.max(2, Math.round(w / 0.08)) : Math.round(9 / n); for (let i = 0; i < m; i++) eye(big ? 0.028 : 0.019, ((i + 0.5) / m - 0.5) * w * 0.96, 0, 0.0915); }
      const spot = new THREE.SpotLight(0xffffff, 0, 0, (head ? 15 : 38) * DEG, head ? 0.7 : 0.9), air = head ? beam(w, 10 * DEG, 9, this.room) : beam(w, 17 * DEG, 5, this.room);
      air.position.z = spot.position.z = head ? 0.06 : 0.1;
      spot.target.position.set(0, 0, 1);
      spot.add(spot.target);
      part.add(spot, air);
      part.position.x = (k + 0.5) * w - this.wide() / 2;
      out.add(part);
      this.outlets.push({ part, glass, spot, air });
    }
  }

  place(f: Fixture): void {
    const q = turnOf(f, this.group.quaternion), p = new THREE.Vector3();
    this.group.position.set(f.x, f.y, f.z);
    // However it is turned, it lies on the spot it stands on: its lowest corner is there.
    let low = Infinity;
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? this.box.max.x : this.box.min.x, i & 2 ? this.box.max.y : this.box.min.y, i & 4 ? this.box.max.z : this.box.min.z);
      low = Math.min(low, p.applyQuaternion(q).y);
    }
    const back = q.clone().invert();
    this.body.position.set(0, -low, 0).applyQuaternion(back);
    this.name.sprite.position.set(0, this.kind === 'head' ? 0.29 : this.kind === 'stick' ? STICK.tall + 0.02 : 0.1, 0).applyQuaternion(back);
    this.name.sprite.center.set(0.5, -0.4); // over it on the screen from everywhere, so that it never covers it
    this.group.add(this.name.sprite);
  }

  /** Its address, over it; `on`: it is the one that is picked. */
  call(text: string, on: boolean): void { this.name.write(text, on); }

  shine(l: Light): void {
    this.name.edge(screenColour(mean(l)));
    if (this.stick) { this.rise(this.stick, l); return; }
    const parts = this.kind === 'head' ? [mean(l)] : l.sections, n = parts.length, full = this.kind === 'head' ? 110 : this.kind === 'bar' ? 26 : 45;
    if (this.outlets.length !== n) this.open(n);
    parts.forEach((p, i) => {
      const o = this.outlets[i], most = Math.max(p.r, p.g, p.b), c = new THREE.Color(p.r, p.g, p.b);
      o.spot.color.copy(c);
      o.spot.intensity = most > 0 ? full / n : 0;
      o.air.material.uniforms.color.value.copy(c);
      o.air.visible = most > 0; // the spot stays, at nothing: another number of lights makes three.js compile every surface again
      if (most > 0) o.glass.color.copy(c).multiplyScalar(1 / Math.max(1, most)).lerp(new THREE.Color(1, 1, 1), 0.25 * Math.min(1, most));
      else o.glass.color.set(0x6f7788);
    });
    this.pan.rotation.y = (l.pan || 0) * DEG;
    this.tilt.rotation.x = -(l.tilt === null ? HEAD_REST : 90 + l.tilt) * DEG;
  }

  private rise(to: NonNullable<Lamp['stick']>, l: Light): void {
    const n = Math.min(MANY, l.sections.length), c = to.tube.material.uniforms.c.value as THREE.Vector3[], all = mean(l);
    to.tube.material.uniforms.n.value = n;
    for (let k = 0; k < n; k++) { const s = l.sections[k]; c[Math.floor(upStick(this.first, k, n) * n)].set(s.r, s.g, s.b); }
    to.glow.color.setRGB(all.r, all.g, all.b);
    to.glow.intensity = Math.max(all.r, all.g, all.b) > 0 ? 2.4 : 0; // (it stays, at nothing, as the spots do)
    to.tube.visible = to.glow.intensity > 0;
  }

  gone(): void {
    empty(this.group);
    if (this.stick) { this.stick.tube.material.dispose(); this.stick.glow.dispose(); }
    this.name.gone();
    this.outlets.forEach(function (o) { o.spot.dispose(); });
  }
}

/** The ceiling's lights, all of them in one draw: points as large as their distance makes them. One that is not lit is still there, a grey dot. */
class Overhead {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** The picture's height in its own pixels, and how many of them are one of the page's. */
  readonly tall = { value: 1 };
  readonly ratio = { value: 1 };
  private zones: Array<string | null> = [];

  constructor() {
    this.points = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      uniforms: { tall: this.tall, ratio: this.ratio },
      vertexShader: `
        attribute vec4 light; attribute vec3 hue;
        uniform float tall; uniform float ratio;
        varying vec3 c; varying float glow; varying float over;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          // Looked straight down on, as in the floor plan, it is drawn on the floor under it: from there one asks what it hangs over.
          float down = smoothstep(0.97, 0.9995, viewMatrix[1][2]);
          over = max(step(w.y, cameraPosition.y), step(0.5, down));
          w.y *= 1.0 - down;
          vec4 e = viewMatrix * w;
          glow = light.a;
          // Looked down on, a weak one too has its own colour and none of the grey of an unlit one, brighter than it is: in the dark room one sees it at once.
          c = mix(light.rgb, hue * mix(0.45, 1.0, glow), over * smoothstep(0.0, 0.15, glow));
          gl_Position = projectionMatrix * e;
          // A lamp and its glow. Looked down on, never so small that its colour is lost, nor, however near, so large that it covers the floor.
          float size = mix(0.34, 0.5, over) * projectionMatrix[1][1] * tall * 0.5 / max(0.1, -e.z);
          gl_PointSize = clamp(size, mix(4.0, 26.0, over) * ratio, mix(1e3, 52.0 * ratio, over));
        }`,
      fragmentShader: `
        varying vec3 c; varying float glow; varying float over;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          if (r > 1.0) discard;
          // Looked down on, one that is lit is a wide lamp, and one that is not a small dot: so they are told apart where all are white, too.
          float lit = over * smoothstep(0.0, 0.3, glow), edge = mix(mix(0.16, 0.12, over), 0.3, lit);
          float lamp = 1.0 - smoothstep(edge, edge + 0.08, r);
          float rim = over * 0.6 * (1.0 - smoothstep(edge + 0.08, mix(0.3, 0.6, lit), r)); // dark round it, and not as far as the next one: it shows on a bright wall too
          float shine = mix(0.55, 0.9, over) * glow * pow(1.0 - r, mix(2.5, 1.5, over));
          gl_FragColor = vec4(c * (lamp + shine * (1.0 - lamp)), max(lamp, rim));
        }`,
      // Drawn after the room and before everything that stands in it, whatever is nearer: no light of the ceiling ever hides a
      // stage light, a handle or an address. (That is also why it is not called transparent: those are drawn last.)
      depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.points.renderOrder = -1;
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  hang(c: Ceiling | null): void {
    const lights = c ? c.lights : [], g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(lights.reduce(function (all, l) { all.push(l.x, l.y, l.z); return all; }, [] as number[]), 3));
    g.setAttribute('light', new THREE.BufferAttribute(new Float32Array(lights.length * 4), 4)); // how it looks, and how strongly it glows
    g.setAttribute('hue', new THREE.BufferAttribute(new Float32Array(lights.length * 3), 3)); // its colour as bright as it can be
    this.points.geometry.dispose();
    this.points.geometry = g;
    this.points.visible = lights.length > 0;
    this.zones = lights.map(function (l) { return l.zone; });
  }

  /** Gives every light its zone's colour; says whether any is lit. */
  shine(colours: Map<string, Colour>): boolean {
    const a = this.points.geometry.getAttribute('light') as THREE.BufferAttribute, h = this.points.geometry.getAttribute('hue') as THREE.BufferAttribute;
    type Look = { light: [number, number, number, number]; hue: [number, number, number] };
    const looks = new Map<string | null, Look>(), look = function (c: Colour): Look {
      const most = Math.max(c.r, c.g, c.b), eye = function (v: number): number { return Math.pow(Math.min(1, v), 1 / 2.2); }, k = most > 0 ? 1 / most : 0;
      return { light: [...lampColour(c), eye(most)], hue: [eye(c.r * k), eye(c.g * k), eye(c.b * k)] };
    };
    colours.forEach(function (c, id) { looks.set(id, look(c)); });
    const off = look(DARK.sections[0]);
    let lit = false;
    this.zones.forEach(function (id, i) {
      const l = looks.get(id) || off;
      a.setXYZW(i, ...l.light); h.setXYZ(i, ...l.hue);
      lit = lit || l.light[3] > 0;
    });
    if (a) a.needsUpdate = h.needsUpdate = true;
    return lit;
  }
}

/** The room and everything in it. `show` draws a rig as it is; what is dragged is told, never kept here. */
export class Room {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);
  private orbit: OrbitControls;
  private hand: TransformControls;
  private lamps = new Map<string, Lamp>();
  private shell = new THREE.Group();
  private booth = new THREE.Group();
  private crowd = new THREE.Group();
  private sides = [sign(), sign()];
  private overhead = new Overhead();
  private boothName = sign();
  private crowdName = sign();
  private size = { value: new THREE.Vector2(6, 4) };
  private house = new THREE.HemisphereLight(0xdfe6ff, 0x4a4038, 2);
  private rig: Rig | null = null;
  private chosen: string | null = null;
  private mode: 'translate' | 'rotate' = 'translate';
  private stale = true;
  private light: ReturnType<typeof setTimeout> | undefined;
  private built = '';
  private stood = '';

  constructor(private canvas: HTMLCanvasElement, private heard: Heard, private gl = new THREE.WebGLRenderer({ canvas, antialias: window.devicePixelRatio < 2 })) { // smoothed edges are half of what a draw costs, and hardly seen on a Retina screen
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene.background = new THREE.Color(0x08090c);
    this.boothName.write('DJ', false); this.crowdName.write('crowd', false);
    this.sides[0].write('LEFT', false); this.sides[1].write('RIGHT', false);
    this.shell.renderOrder = -2;
    this.scene.add(this.house, this.shell, this.overhead.points, this.booth, this.crowd, this.sides[0].sprite, this.sides[1].sprite);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.15));
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.3, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x7fd1ff }));
    ring.position.y = 0.012;
    const hold = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.1), new THREE.MeshBasicMaterial({ visible: false }));
    this.crowd.add(ring, hold, this.crowdName.sprite);
    this.crowdName.sprite.position.y = 0.3;

    this.orbit = new OrbitControls(this.camera, canvas);
    this.orbit.minDistance = 0.3; this.orbit.maxDistance = 60;
    this.orbit.zoomToCursor = true;
    this.hand = new TransformControls(this.camera, canvas);
    this.hand.minY = 0;
    this.hand.setSize(0.75);
    this.hand.setRotationSnap(5 * DEG);
    this.scene.add(this.hand.getHelper());
    // Of its handles: the arrows, the square on the floor and the three rings. The others move or tumble a light in the
    // plane of the screen, which lifts it or tips it over without one meaning to.
    const kit = this.hand.getHelper().children[0] as unknown as { [part in 'gizmo' | 'picker']: { [mode: string]: THREE.Object3D } };
    [kit.gizmo.translate, kit.picker.translate, kit.gizmo.rotate, kit.picker.rotate].forEach(function (o) {
      o.children.filter(function (h) { return !/^(X|Y|Z|XZ)$/.test(h.name); }).forEach(function (h) { o.remove(h); });
    });
    const again = this.again.bind(this);
    this.orbit.addEventListener('change', again);
    this.hand.addEventListener('change', again);
    this.hand.addEventListener('dragging-changed', (e) => { this.orbit.enabled = !e.value; });
    this.hand.addEventListener('objectChange', () => this.tell());
    this.hand.addEventListener('mouseUp', () => { this.setMode(this.mode); this.heard.dropped(); });
    this.listen();
    new ResizeObserver(again).observe(canvas);
    this.look('above');
    const frame = (): void => { requestAnimationFrame(frame); if (this.stale) this.draw(); };
    frame();
  }

  again(): void { this.stale = true; }

  private draw(): void {
    this.stale = false;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(2, window.devicePixelRatio);
    this.gl.setPixelRatio(ratio);
    this.overhead.ratio.value = ratio; this.overhead.tall.value = h * ratio;
    this.gl.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const k = Math.tan(this.camera.fov / 2 * DEG) / Math.tan(22.5 * DEG); // signs are the same size on the screen however wide one looks
    this.scene.traverse(function (o) { if (o instanceof THREE.Sprite && o.userData.size) o.scale.set(o.userData.size[0] * k, o.userData.size[1] * k, 1); });
    this.gl.render(this.scene, this.camera);
  }

  /** Draws this rig, whatever was drawn before. */
  show(rig: Rig): void {
    this.rig = rig;
    this.size.value.set(rig.room.radius, rig.room.height);
    this.hand.maxY = rig.room.height;
    const shape = JSON.stringify(rig.room), booth = JSON.stringify(rig.booth);
    if (shape !== this.built) { this.built = shape; this.build(rig.room); }
    if (booth !== this.stood) { this.stood = booth; this.stand(rig.booth); } // apart from the room, whose fine meshes are too much for every move of a drag
    this.crowd.position.set(rig.audience.x, 0, rig.audience.z);
    this.lamps.forEach((lamp, id) => {
      if (rig.fixtures.some(function (f) { return f.id === id && f.kind === lamp.kind && f.length === lamp.length; })) return;
      this.scene.remove(lamp.group); lamp.gone(); this.lamps.delete(id);
    });
    rig.fixtures.forEach((f) => {
      let lamp = this.lamps.get(f.id);
      if (!lamp) { lamp = new Lamp(f.kind, f.length, this.size); lamp.group.name = f.id; this.lamps.set(f.id, lamp); this.scene.add(lamp.group); lamp.shine(lightOf(f, rig.profiles[f.profile], {})); }
      lamp.first = (rig.profiles[f.profile] || {}).first;
      lamp.place(f);
      lamp.call(String(f.address), f.id === this.chosen);
    });
    // What was picked may be gone, or be another body of the same name.
    if (this.chosen !== null && this.hand.object !== this.thing(this.chosen)) this.pick(this.chosen);
    // Left and right as the crowd sees them, at the wall.
    const x = rig.booth.x - rig.audience.x, z = rig.booth.z - rig.audience.z, d = Math.hypot(x, z) || 1, r = rig.room.radius + 0.4;
    this.sides[0].sprite.position.set(z / d * r, 0.2, -x / d * r);
    this.sides[1].sprite.position.set(-z / d * r, 0.2, x / d * r);
    this.again();
  }

  private build({ radius: r, height: h }: Rig['room']): void {
    empty(this.shell); this.shell.clear();
    // One-sided, each seen from inside only: from outside and from above one looks into the room.
    this.shell.add(
      new THREE.Mesh(new THREE.RingGeometry(0, r, 192, 96).rotateX(-Math.PI / 2), paint(0x4b4f58)),
      new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 384, 80, true).translate(0, h / 2, 0), paint(0x8b8f9a, THREE.BackSide)),
      new THREE.Mesh(new THREE.RingGeometry(0, r, 192, 96).rotateX(Math.PI / 2).translate(0, h, 0), paint(0x9a9ea8)),
    );
    this.shell.children.forEach(function (o) { o.raycast = function () { /* nobody presses the room, and its meshes are fine */ }; });
    const grid = new THREE.PolarGridHelper(r, 12, Math.max(1, Math.round(r)), 96, 0x767c88, 0x666c78);
    grid.position.y = 0.006;
    const rim = new THREE.PolarGridHelper(r, 1, 1, 96, 0x767c88, 0x767c88).rotateY(0);
    rim.position.y = h;
    this.shell.add(grid, rim);
  }

  private stand(b: Booth): void {
    empty(this.booth); this.booth.clear();
    const table = new THREE.Mesh(new THREE.BoxGeometry(b.width, b.height, b.depth).translate(0, b.height / 2, 0), new THREE.MeshStandardMaterial({ color: 0x3a4660, roughness: 0.7 }));
    const front = new THREE.Mesh(new THREE.PlaneGeometry(b.width * 0.94, b.height * 0.86).translate(0, b.height / 2, b.depth / 2 + 0.004), new THREE.MeshStandardMaterial({ color: 0x5b7bb8, roughness: 0.7 }));
    this.boothName.sprite.position.y = b.height + 0.25;
    table.renderOrder = front.renderOrder = -2;
    this.booth.add(table, front, this.boothName.sprite);
    this.booth.position.set(b.x, 0, b.z);
    this.booth.rotation.set(0, b.yaw * DEG, 0);
  }

  private thing(id: string): THREE.Object3D | undefined {
    const l = this.lamps.get(id);
    return id === 'booth' ? this.booth : id === 'audience' ? this.crowd : l && l.group;
  }

  private things(): string[] { return Array.from(this.lamps.keys()).concat('booth', 'audience'); }

  /** Puts the handles on a light, the booth or the crowd's mark; null takes them away. */
  pick(id: string | null): void {
    const o = id === null ? undefined : this.thing(id);
    const before = this.chosen;
    this.chosen = o ? id : null;
    if (o) this.hand.attach(o); else this.hand.detach();
    this.setMode(this.mode);
    this.lamps.forEach((l, k) => { const f = this.rig!.fixtures.find(function (x) { return x.id === k; }); if (f) l.call(String(f.address), k === this.chosen); });
    if (before !== this.chosen) this.heard.picked(this.chosen);
    this.again();
  }

  /** Lets go of what is being dragged, with the button still down. False when nothing is. Where it goes back to, the page knows. */
  cancel(): boolean {
    if (!this.hand.dragging) return false;
    this.hand.pointerUp(null);
    this.orbit.enabled = false; // the button is still down, and must not turn the view now
    return true;
  }

  setMode(mode: 'translate' | 'rotate'): void {
    this.mode = mode;
    const light = this.chosen !== null && this.lamps.has(this.chosen), turn = mode === 'rotate';
    this.hand.setMode(mode);
    this.hand.setSpace(turn ? 'local' : 'world');
    this.hand.showX = this.hand.showZ = light || !turn;
    this.hand.showY = light || turn && this.chosen === 'booth';
    this.again();
  }

  look(from: View): void {
    const o = this.orbit, r = this.size.value.x;
    o.maxPolarAngle = from === 'crowd' ? 0.93 * Math.PI : 0.5 * Math.PI;
    this.camera.fov = from === 'crowd' ? 75 : 45;
    if (from === 'crowd' && this.rig) {
      const a = this.rig.audience, b = this.rig.booth, to = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
      const eye = new THREE.Vector3(a.x, 0, a.z).addScaledVector(to, -1.5), most = reach(this.rig) - 0.2; // from its last row one sees every light
      if (eye.length() > most) eye.setLength(most);
      this.camera.position.set(eye.x, 1.65, eye.z);
      o.target.set(eye.x + to.x * 0.8, 1.7, eye.z + to.z * 0.8); // so near that dragging turns the head
    } else {
      this.camera.position.set(0, from === 'top' ? r * 2.7 : r * 1.9, from === 'top' ? 0.01 : r * 1.5);
      o.target.set(0, 0, from === 'top' ? 0 : -r * 0.15);
    }
    o.update();
    this.again();
  }

  /** Hangs this ceiling, whatever hung before; null: none. Its lights are only looked at: nothing here can be pressed. */
  hang(c: Ceiling | null): void { this.overhead.hang(c); this.again(); }

  /** What every light gives now, and every zone of the ceiling. The more light there is, the lower the house lights, so that it shows. */
  shine(lights: Map<string, Light>, zones: Map<string, Colour>): void {
    let lit = this.overhead.shine(zones);
    this.lamps.forEach(function (l, id) { const now = lights.get(id) || DARK; l.shine(now); lit = lit || screenColour(mean(now)) !== ''; });
    // Under a ceiling they stay low for a while after the last light has gone: a blackout is dark in the picture too.
    if (lit || !this.overhead.points.visible) { clearTimeout(this.light); this.light = undefined; this.house.intensity = lit ? 0.9 : 2; }
    else if (this.house.intensity < 2 && this.light === undefined) this.light = setTimeout(() => { this.light = undefined; this.house.intensity = 2; this.again(); }, 8000);
    this.again();
  }

  private tell(): void {
    const o = this.hand.object, id = this.chosen;
    if (!o || id === null || !this.rig) return;
    const far = Math.hypot(o.position.x, o.position.z), most = reach(this.rig);
    if (far > most) { o.position.x *= most / far; o.position.z *= most / far; }
    const cm = function (v: number): number { return Math.round(v * 100) / 100 || 0; };
    this.heard.moved(id, Object.assign({ x: cm(o.position.x), y: cm(o.position.y), z: cm(o.position.z) }, anglesOf(o.quaternion)));
  }

  private listen(): void {
    const c = this.canvas, ray = new THREE.Raycaster();
    const at = function (e: PointerEvent): { x: number; y: number; button: number } {
      const r = c.getBoundingClientRect();
      return { x: (e.clientX - r.left) / r.width * 2 - 1, y: 1 - (e.clientY - r.top) / r.height * 2, button: e.button };
    };
    /** What one sees at this point of the canvas, in pixels: an address, which is drawn over everything, or else the nearest thing itself. */
    const drawn = (x: number, y: number): Under | null => {
      ray.setFromCamera(new THREE.Vector2(x / c.clientWidth * 2 - 1, 1 - y / c.clientHeight * 2), this.camera);
      let best: Under | null = null, least = Infinity;
      this.things().forEach((id) => {
        ray.intersectObject(this.thing(id)!, true).forEach(function (h) {
          const sign = h.object instanceof THREE.Sprite, rank = sign ? h.distance - 1000 : h.distance;
          if (rank < least && (sign || ((h.object as THREE.Mesh).material as THREE.Material).visible)) { least = rank; best = { id, on: sign ? 'sign' : 'body' }; }
        });
      });
      return best;
    };
    /** What a press takes: what one sees there; a light whose body is no more than 4 pixels away, for a bar is thin; or the light in whose reach it is. */
    const under = (e: PointerEvent): Under | null => {
      const r = c.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, here = drawn(x, y);
      if (here && (here.on === 'sign' || this.lamps.has(here.id))) return here;
      for (const far of [2, 4]) for (let k = 0; k < 8; k++) {
        const by = drawn(x + far * Math.cos(k * Math.PI / 4), y + far * Math.sin(k * Math.PI / 4));
        if (by && by.on === 'body' && this.lamps.has(by.id)) return by;
      }
      if (here) return here;
      drawn(x, y); // the ray is where the pointer is again
      let best: Under | null = null, least = Infinity;
      this.things().forEach((id) => {
        ray.intersectObject(this.thing(id)!, true).forEach(function (h) { const d = ray.ray.distanceToPoint(h.object.getWorldPosition(new THREE.Vector3())); if (d < least) { least = d; best = { id, on: 'near' }; } });
      });
      return best;
    };
    let down: { x: number; y: number } | null = null;
    // After the controls' own listeners: whoever presses a light itself, not one of its handles, drags it over the floor.
    c.addEventListener('pointerdown', (e) => {
      down = null;
      if (e.button !== 0) return;
      const on = under(e), held = this.hand.dragging ? this.hand.axis : null;
      // What one sees is what one takes: an address, or the body of another light than the picked one, whatever handle lies
      // over it (what can be pressed of a handle is far wider than what is drawn of it). Else a handle does what it says;
      // the arrow up, looked at from its point, slides.
      const seen = on && (on.on === 'sign' || on.on === 'body' && on.id !== this.chosen && this.lamps.has(on.id));
      if (held && !seen && !(held === 'Y' && this.hand.mode === 'translate' && this.orbit.getPolarAngle() < 20 * DEG)) return;
      const id = on ? on.id : held ? this.chosen : null;
      this.hand.dragging = false;
      if (id === null) { down = { x: e.clientX, y: e.clientY }; return; }
      this.pick(id);
      this.hand.setMode('translate');
      this.hand.setSpace('world');
      this.hand.axis = 'XZ';
      this.hand.getHelper().updateMatrixWorld(true);
      // Pressed where the floor at its height is not (over the horizon, say), a light is picked and not dragged: the handles
      // would go on from where the last drag began, and take it there.
      const start = (this.hand as unknown as { pointStart: THREE.Vector3 }).pointStart.setScalar(NaN);
      this.hand.pointerDown(at(e) as unknown as PointerEvent);
      if (isNaN(start.x)) { start.setScalar(0); this.hand.pointerUp(null); this.orbit.enabled = false; } // until the button is up
    });
    c.addEventListener('pointerup', (e) => { this.orbit.enabled = true; if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) this.pick(null); down = null; });
    c.addEventListener('pointermove', (e) => { if (!e.buttons) c.style.cursor = this.hand.axis || under(e) !== null ? 'grab' : ''; });
  }
}
