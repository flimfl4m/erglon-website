// The WebGL stage for the exploded core: renderer, camera, lights, a procedural room for reflections (no HDR file),
// a soft contact shadow, and the model. It draws only when asked (invalidate) and projects the parts' anchor points
// to the screen for the HTML labels. This module (and three.js) is a separate chunk, loaded on the home page only.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildCore, type CoreModel } from './model';
import { posedBounds, centre, fitScale, projectedSize } from './frame';
import { poseAt, type PartKey, type Pose } from './pose';
import { shadowTexture } from './textures';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where to draw the core: inside `rect` (canvas pixels), using `fill` of it, never larger than `cap` px per mm,
 * turned by `roll` degrees about the line of sight.
 */
export interface Framing {
  rect: Rect;
  fill: number;
  cap: number;
  roll?: number;
}

const FOV = 20;
const RAD = Math.PI / 180;

export class CoreStage {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 1, 2000);
  private roll = new THREE.Group();
  private tilt = new THREE.Group();
  private turn = new THREE.Group();
  private model: CoreModel;
  private shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private envTarget: THREE.WebGLRenderTarget;
  private w = 1;
  private h = 1;
  private pose: Pose = poseAt(0);
  private framing: Framing = { rect: { x: 0, y: 0, w: 1, h: 1 }, fill: 0.7, cap: Infinity };
  private extra = { yaw: 0, pitch: 0 };
  private frameRequest = 0;
  private v = new THREE.Vector3();
  lost = false;
  onLost: (() => void) | null = null;
  onRender: (() => void) | null = null;

  constructor(host: HTMLElement, opts: { preserveDrawingBuffer?: boolean } = {}) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: !!opts.preserveDrawingBuffer,
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.addEventListener('webglcontextlost', this.handleLost);
    host.appendChild(this.canvas);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.envTarget = pmrem.fromScene(room, 0.04);
    room.dispose();
    pmrem.dispose();
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.55;

    // One warm key light from the upper left, one cool rim light from behind on the right.
    const key = new THREE.DirectionalLight(0xfff1e0, 2.4);
    key.position.set(-0.6, 0.9, 0.8);
    const rim = new THREE.DirectionalLight(0x8ab4ff, 2.8);
    rim.position.set(0.9, 0.35, -1);
    this.scene.add(key, rim);

    const shadowMap = shadowTexture();
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false, opacity: 0.85 }),
    );
    this.shadow.renderOrder = -1;

    this.model = buildCore();
    this.turn.add(this.model.root);
    this.tilt.add(this.shadow, this.turn);
    this.roll.add(this.tilt);
    this.scene.add(this.roll);
  }

  private handleLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
    cancelAnimationFrame(this.frameRequest);
    this.onLost?.();
  };

  /** Size in CSS pixels; the device pixel ratio is capped by the caller. */
  resize(w: number, h: number, dpr: number): void {
    this.w = Math.max(1, Math.round(w));
    this.h = Math.max(1, Math.round(h));
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.w, this.h, false);
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
    this.invalidate();
  }

  get size(): { w: number; h: number } {
    return { w: this.w, h: this.h };
  }

  setPose(pose: Pose): void {
    this.pose = pose;
    this.invalidate();
  }

  setFraming(f: Framing): void {
    this.framing = f;
    this.invalidate();
  }

  /** Small turns on top of the pose: the idle sway and the pointer, in degrees. */
  setExtra(yaw: number, pitch: number): void {
    this.extra.yaw = yaw;
    this.extra.pitch = pitch;
    this.invalidate();
  }

  /** Pixels per millimetre for a pose drawn into a rectangle (used to keep the core's size from the hero on). */
  static scaleFor(pose: Pose, w: number, h: number, fill: number): number {
    return fitScale(posedBounds(pose), pose.yaw, pose.pitch, w, h, fill);
  }

  invalidate(): void {
    if (this.frameRequest || this.lost) return;
    this.frameRequest = requestAnimationFrame(() => {
      this.frameRequest = 0;
      this.render();
    });
  }

  /** What the last frame drew: render-core.mjs holds the model to the triangle budget. */
  stats(): { triangles: number; calls: number; textures: number; geometries: number } {
    const i = this.renderer.info;
    return { triangles: i.render.triangles, calls: i.render.calls, textures: i.memory.textures, geometries: i.memory.geometries };
  }

  render(): void {
    if (this.lost) return;
    const pose = this.pose;
    const yaw = pose.yaw + this.extra.yaw;
    const pitch = pose.pitch + this.extra.pitch;
    this.model.apply(pose);

    // Centre the posed model on the pivot, then size and place it.
    const b = posedBounds(pose);
    const c = centre(b);
    this.model.root.position.set(-c[0], -c[1], -c[2]);
    this.turn.rotation.y = yaw * RAD;
    this.tilt.rotation.x = pitch * RAD;

    const { rect, fill, cap } = this.framing;
    const roll = this.framing.roll ?? 0;
    this.roll.rotation.z = roll * RAD;
    const scale = Math.min(cap, fitScale(b, yaw, pitch, rect.w, rect.h, fill, roll)); // px per mm
    const dist = this.h / 2 / (scale * Math.tan((FOV / 2) * RAD));
    this.camera.fov = FOV;
    this.camera.aspect = this.w / this.h;
    this.camera.near = Math.max(1, dist - 200);
    this.camera.far = dist + 200;
    this.camera.position.set(0, 0, dist);
    this.camera.lookAt(0, 0, 0);
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    this.camera.setViewOffset(this.w, this.h, this.w / 2 - cx, this.h / 2 - cy, this.w, this.h);
    this.camera.updateProjectionMatrix();

    // The shadow lies on a floor under the core (in the tilted frame, so the floor faces the viewer a little).
    const size = projectedSize(b, yaw, 0);
    const halfDepth = (b.max[2] - b.min[2]) / 2;
    const spanX = size.w;
    const spanZ = Math.abs(Math.sin(yaw * RAD)) * 2 * DIMS_HALF + Math.abs(Math.cos(yaw * RAD)) * 2 * halfDepth;
    this.shadow.scale.set(spanX * 1.15, 1, Math.max(14, spanZ * 0.55));
    this.shadow.position.set(0, b.min[1] - c[1] - 2.5, 0);
    // A rolled diagram has no floor to stand on: its shadow fades out.
    this.shadow.material.opacity = 0.85 * (0.55 + 0.45 * pose.shell) * (1 - Math.min(1, Math.abs(roll) / 20));

    this.renderer.render(this.scene, this.camera);
    this.onRender?.();
  }

  /** A part's anchor point on the canvas, in CSS pixels. */
  project(key: PartKey): { x: number; y: number } {
    this.model.anchors[key].getWorldPosition(this.v);
    this.v.project(this.camera);
    return { x: ((this.v.x + 1) / 2) * this.w, y: ((1 - this.v.y) / 2) * this.h };
  }

  dispose(): void {
    cancelAnimationFrame(this.frameRequest);
    this.canvas.removeEventListener('webglcontextlost', this.handleLost);
    this.model.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.map?.dispose();
    this.shadow.material.dispose();
    this.envTarget.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}

const DIMS_HALF = 11.9;

/** Creates the stage, or returns null when WebGL isn't available. */
export function createStage(host: HTMLElement, opts: { preserveDrawingBuffer?: boolean } = {}): CoreStage | null {
  try {
    return new CoreStage(host, opts); // WebGLRenderer throws when it can't get a context
  } catch {
    return null;
  }
}
