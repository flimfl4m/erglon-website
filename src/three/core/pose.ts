// The exploded core's timeline as a pure function of scroll progress, shared by the live stage,
// the still renders (scripts/render-core.mjs) and the unit tests. No three.js here: this module also runs before
// three.js has loaded, to drive the HTML parts of the sequence (labels, captions, the hero fading).
//
//   0.00–0.10  the hero text fades; the core turns to a three-quarter view and centres
//   0.10–0.45  SENSE: the screws back out; the optics, the front frame and the detector slide forward in turn;
//              each label locks on as its part settles; the detector warms up along the thermal ramp
//   0.45–0.70  PROCESS: the body slides back and fades to its edges; the processing board comes forward; the
//              storage chip lifts and lights
//   0.70–0.85  the rear board separates; all seven labels together, held for a beat
//   0.85–1.00  UNDERSTAND: everything closes up, the core moves aside, the sensor feed appears beside it
//
// Distances are millimetres along the core's optical axis (+ forward, towards the scene), angles are degrees.

export const PART_KEYS = ['optics', 'shutter', 'detector', 'isp', 'storage', 'interfaces', 'body'] as const;
export type PartKey = (typeof PART_KEYS)[number];

export interface Pose {
  /** Turn of the core about its vertical axis, and its tilt towards the viewer. */
  yaw: number;
  pitch: number;
  /** Offsets along the optical axis. */
  barrel: number;
  elements: [number, number, number];
  screws: number;
  /** Screw rotation as they back out, in turns. */
  screwTurn: number;
  frame: number;
  detector: number;
  body: number;
  isp: number;
  rear: number;
  /** The storage chip's lift off its board, 0–1. */
  storageLift: number;
  /** Body shell opacity: 1 solid, 0 edges only. */
  shell: number;
  /** Detector warm-up along the thermal ramp, and the storage chip's light, 0–1. */
  glow: number;
  storageLight: number;
  /** Label visibility, 0–1. */
  labels: Record<PartKey, number>;
  /** 0 at the hero's place, 1 at the diagram's. */
  intro: number;
  /** 0 in the diagram, 1 moved aside for the sensor feed. */
  aside: number;
  heroText: number;
  feed: number;
  feedTrack: number;
  /** The "Illustrative exploded view" caption. */
  caption: number;
}

/** When each label locks on (its part has settled). The phone card shows the latest one. */
export const LOCK_AT: Record<PartKey, number> = {
  optics: 0.235,
  shutter: 0.315,
  detector: 0.395,
  body: 0.555,
  isp: 0.615,
  storage: 0.675,
  interfaces: 0.785,
};
export const LABELS_OFF: [number, number] = [0.85, 0.875];

/** Which side of its part each label (and each number in the exploded still) sits on. */
export const LABEL_SIDE: Record<PartKey, 'up' | 'down'> = {
  optics: 'up',
  shutter: 'down',
  detector: 'up',
  isp: 'down',
  storage: 'up',
  interfaces: 'down',
  body: 'up',
};

export const HERO_ANGLE = { yaw: 30, pitch: 14 };
export const DIAGRAM_ANGLE = { yaw: 60, pitch: 18 };
export const ASIDE_ANGLE = { yaw: 36, pitch: 12 };

/** Full travel of each part (mm). */
export const TRAVEL = { barrel: 38, elements: [27.1, 25.6, 24.1] as [number, number, number], screwsBack: 5, frame: 24, detector: 14, body: -18, isp: 7, rear: -27 };

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** 0 before a, 1 after b, linear between. */
export const seg = (p: number, a: number, b: number) => clamp01((p - a) / (b - a));
const smooth = (t: number) => t * t * (3 - 2 * t);
const outCubic = (t: number) => 1 - (1 - t) ** 3;
const inOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function poseAt(progress: number): Pose {
  const p = clamp01(progress);
  // Everything closes up again during UNDERSTAND.
  const open = 1 - inOutCubic(seg(p, 0.85, 0.94));

  const intro = inOutCubic(seg(p, 0, 0.1));
  const aside = inOutCubic(seg(p, 0.86, 0.95));
  // A slow drift while the diagram is open keeps it alive under the scroll.
  const drift = 6 * seg(p, 0.1, 0.85);
  const yaw = mix(mix(HERO_ANGLE.yaw, DIAGRAM_ANGLE.yaw + drift, intro), ASIDE_ANGLE.yaw, aside);
  const pitch = mix(mix(HERO_ANGLE.pitch, DIAGRAM_ANGLE.pitch, intro), ASIDE_ANGLE.pitch, aside);

  const back = outCubic(seg(p, 0.1, 0.17));
  const frame = TRAVEL.frame * outCubic(seg(p, 0.22, 0.32)) * open;
  const lens = outCubic(seg(p, 0.14, 0.24));
  const elements = TRAVEL.elements.map((d, i) => d * outCubic(seg(p, 0.15 + 0.012 * i, 0.25 + 0.012 * i)) * open) as [number, number, number];

  const labelOff = 1 - seg(p, LABELS_OFF[0], LABELS_OFF[1]);
  const labels = Object.fromEntries(
    Object.entries(LOCK_AT).map(([k, at]) => [k, smooth(seg(p, at, at + 0.025)) * labelOff]),
  ) as Record<PartKey, number>;

  return {
    yaw,
    pitch,
    barrel: TRAVEL.barrel * lens * open,
    elements,
    // The screws back out of the frame, then travel in front of it.
    screws: TRAVEL.screwsBack * back * open + frame,
    screwTurn: -2 * back * open,
    frame,
    detector: TRAVEL.detector * outCubic(seg(p, 0.3, 0.4)) * open,
    // The body fades to its edges before it slides back over the boards.
    body: TRAVEL.body * inOutCubic(seg(p, 0.46, 0.56)) * open,
    shell: Math.max(1 - smooth(seg(p, 0.45, 0.51)), smooth(seg(p, 0.86, 0.92))),
    isp: TRAVEL.isp * outCubic(seg(p, 0.53, 0.62)) * open,
    storageLift: outCubic(seg(p, 0.62, 0.68)) * open,
    rear: TRAVEL.rear * outCubic(seg(p, 0.7, 0.79)) * open,
    glow: seg(p, 0.33, 0.45) * (1 - seg(p, 0.85, 0.9)),
    storageLight: seg(p, 0.64, 0.7) * (1 - seg(p, 0.85, 0.9)),
    labels,
    intro,
    aside,
    heroText: 1 - seg(p, 0, 0.08),
    feed: smooth(seg(p, 0.9, 0.95)),
    feedTrack: seg(p, 0.9, 1),
    caption: seg(p, 0.12, 0.16) * (1 - seg(p, 0.84, 0.87)),
  };
}

/** The label to show on a phone: the part that locked last and is still shown, or null. */
export function currentPart(pose: Pose): PartKey | null {
  let best: PartKey | null = null;
  for (const k of PART_KEYS) if (pose.labels[k] > 0.5 && (!best || LOCK_AT[k] > LOCK_AT[best])) best = k;
  return best;
}

/** The fully exploded pose used for the still image (all seven parts apart, all labels on). */
export const EXPLODED_PROGRESS = 0.82;
