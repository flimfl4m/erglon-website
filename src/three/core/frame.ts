// The core's dimensions and the framing maths: where the posed model sits and how big it may be drawn. Pure
// functions, no three.js, so the page can lay out labels and captions before the 3D stage has loaded.
import type { Pose } from './pose';

/** Model dimensions in millimetres. z is the optical axis (+ towards the scene); the body is 21 × 21 mm. */
export const DIM = {
  half: 10.5,
  flangeR: 11.9,
  /** Assembled z ranges of each moving part. */
  barrel: [10.8, 20.0],
  frame: [8.4, 10.8],
  screws: [10.8, 12.3],
  detector: [3.0, 5.55],
  body: [-8.6, 8.4],
  isp: [-2.5, -0.4],
  rear: [-10.2, -6.0],
  /** How far the storage chip lifts, and its top in the assembled core. */
  storageLift: 6,
  storageTop: 7.0,
} as const;

/** How much of the hero still's square the assembled core fills (the stills and the live stage agree on it). */
export const HERO_FILL = 0.74;

export interface Bounds {
  min: [number, number, number];
  max: [number, number, number];
}

/** The posed model's bounding box, in model coordinates. */
export function posedBounds(pose: Pose): Bounds {
  const ranges: [number, number][] = [
    [DIM.barrel[0] + pose.barrel, DIM.barrel[1] + pose.barrel],
    [DIM.frame[0] + pose.frame, DIM.frame[1] + pose.frame],
    [DIM.screws[0] + pose.screws, DIM.screws[1] + pose.screws],
    [DIM.detector[0] + pose.detector, DIM.detector[1] + pose.detector],
    [DIM.body[0] + pose.body, DIM.body[1] + pose.body],
    [DIM.isp[0] + pose.isp, DIM.isp[1] + pose.isp],
    [DIM.rear[0] + pose.rear, DIM.rear[1] + pose.rear],
  ];
  const z0 = Math.min(...ranges.map((r) => r[0]));
  const z1 = Math.max(...ranges.map((r) => r[1]));
  const top = Math.max(DIM.flangeR, DIM.storageTop + DIM.storageLift * pose.storageLift);
  return { min: [-DIM.flangeR, -DIM.flangeR, z0], max: [DIM.flangeR, top, z1] };
}

export function centre(b: Bounds): [number, number, number] {
  return [0, 1, 2].map((i) => (b.min[i] + b.max[i]) / 2) as [number, number, number];
}

const RAD = Math.PI / 180;

/** Width and height (mm) of the box as seen by the camera after the core's turn, tilt and roll (orthographic). */
export function projectedSize(b: Bounds, yawDeg: number, pitchDeg: number, rollDeg = 0): { w: number; h: number } {
  const c = centre(b);
  const cy = Math.cos(yawDeg * RAD), sy = Math.sin(yawDeg * RAD);
  const cp = Math.cos(pitchDeg * RAD), sp = Math.sin(pitchDeg * RAD);
  const cr = Math.cos(rollDeg * RAD), sr = Math.sin(rollDeg * RAD);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < 8; i++) {
    const x = (i & 1 ? b.max[0] : b.min[0]) - c[0];
    const y = (i & 2 ? b.max[1] : b.min[1]) - c[1];
    const z = (i & 4 ? b.max[2] : b.min[2]) - c[2];
    // Turn about the vertical axis, then tilt about the horizontal one (the order of the stage's groups).
    const x1 = x * cy + z * sy;
    const z1 = -x * sy + z * cy;
    const y2 = y * cp - z1 * sp;
    // Then the roll about the line of sight (phones lay the diagram along the screen's diagonal).
    const x3 = x1 * cr - y2 * sr;
    const y3 = x1 * sr + y2 * cr;
    minX = Math.min(minX, x3);
    maxX = Math.max(maxX, x3);
    minY = Math.min(minY, y3);
    maxY = Math.max(maxY, y3);
  }
  return { w: maxX - minX, h: maxY - minY };
}

/** Pixels per millimetre that fit the box into a w × h rectangle, using `fill` of it. */
export function fitScale(b: Bounds, yawDeg: number, pitchDeg: number, w: number, h: number, fill: number, rollDeg = 0): number {
  const s = projectedSize(b, yawDeg, pitchDeg, rollDeg);
  return Math.min(w / s.w, h / s.h) * fill;
}
