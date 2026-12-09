import { describe, expect, it } from 'vitest';
import { EXPLODED_PROGRESS, HERO_ANGLE, LOCK_AT, PART_KEYS, currentPart, poseAt, type PartKey } from '../../src/three/core/pose';
import { DIM, fitScale, posedBounds, projectedSize } from '../../src/three/core/frame';

const OFFSETS = ['barrel', 'screws', 'frame', 'detector', 'body', 'isp', 'rear'] as const;
const steps = Array.from({ length: 201 }, (_, i) => i / 200);

describe('poseAt', () => {
  it('starts assembled, in the hero still\'s view', () => {
    const p = poseAt(0);
    // (−0 for the parts that travel backwards)
    for (const k of OFFSETS) expect(Math.abs(p[k])).toBe(0);
    expect(p.elements.map(Math.abs)).toEqual([0, 0, 0]);
    expect(p.storageLift).toBe(0);
    expect(p.shell).toBe(1);
    expect([p.yaw, p.pitch]).toEqual([HERO_ANGLE.yaw, HERO_ANGLE.pitch]);
    expect(p.heroText).toBe(1);
    expect(Object.values(p.labels).every((v) => v === 0)).toBe(true);
  });

  it('ends closed up again and moved aside, with the sensor feed shown', () => {
    const p = poseAt(1);
    for (const k of OFFSETS) expect(Math.abs(p[k])).toBeLessThan(1e-9);
    expect(p.shell).toBe(1);
    expect(p.aside).toBe(1);
    expect(p.feed).toBe(1);
    expect(p.caption).toBe(0);
    expect(Object.values(p.labels).every((v) => v === 0)).toBe(true);
  });

  it('clamps progress outside 0–1', () => {
    expect(poseAt(-1)).toEqual(poseAt(0));
    expect(poseAt(2)).toEqual(poseAt(1));
  });

  it('keeps every fraction within 0–1 and every value finite', () => {
    for (const t of steps) {
      const p = poseAt(t);
      for (const k of ['shell', 'glow', 'storageLight', 'storageLift', 'intro', 'aside', 'heroText', 'feed', 'feedTrack', 'caption'] as const) {
        expect(p[k]).toBeGreaterThanOrEqual(0);
        expect(p[k]).toBeLessThanOrEqual(1);
      }
      for (const v of Object.values(p.labels)) expect(v).toBeGreaterThanOrEqual(0);
      for (const k of OFFSETS) expect(Number.isFinite(p[k])).toBe(true);
    }
  });

  it('shows all seven labels together in the exploded view, and none during UNDERSTAND', () => {
    const p = poseAt(EXPLODED_PROGRESS);
    for (const k of PART_KEYS) expect(p.labels[k]).toBe(1);
    for (const t of steps.filter((t) => t >= 0.875)) expect(Object.values(poseAt(t).labels).every((v) => v === 0)).toBe(true);
  });

  it('locks the SENSE parts front to back, then PROCESS, then the interfaces', () => {
    const order: PartKey[] = ['optics', 'shutter', 'detector', 'body', 'isp', 'storage', 'interfaces'];
    for (let i = 1; i < order.length; i++) expect(LOCK_AT[order[i]]).toBeGreaterThan(LOCK_AT[order[i - 1]]);
    expect(LOCK_AT.detector).toBeLessThan(0.45);
    expect(LOCK_AT.body).toBeGreaterThanOrEqual(0.45);
    expect(LOCK_AT.storage).toBeLessThan(0.7);
    expect(LOCK_AT.interfaces).toBeGreaterThanOrEqual(0.7);
  });

  it('names the part that locked last on phones', () => {
    expect(currentPart(poseAt(0.05))).toBeNull();
    for (const k of PART_KEYS) expect(currentPart(poseAt(LOCK_AT[k] + 0.03))).toBe(k);
    expect(currentPart(poseAt(0.95))).toBeNull();
  });

  it('separates the groups along the axis without overlaps in the exploded view', () => {
    const p = poseAt(EXPLODED_PROGRESS);
    // Front to back: lens barrel, front frame, detector, processing board, body, rear board.
    const z = (r: readonly number[], d: number) => [r[0] + d, r[1] + d];
    const groups = [z(DIM.barrel, p.barrel), z(DIM.frame, p.frame), z(DIM.detector, p.detector), z(DIM.isp, p.isp), z(DIM.body, p.body), z(DIM.rear, p.rear)];
    for (let i = 1; i < groups.length; i++) expect(groups[i][1]).toBeLessThan(groups[i - 1][0]);
    expect(p.shell).toBeLessThan(0.05);
    expect(p.storageLift).toBeGreaterThan(0.95);
  });

  it('glows the detector only while SENSE warms it up, and lights the storage chip in PROCESS', () => {
    expect(poseAt(0.3).glow).toBe(0);
    expect(poseAt(0.5).glow).toBe(1);
    expect(poseAt(0.6).storageLight).toBe(0);
    expect(poseAt(0.75).storageLight).toBe(1);
    expect(poseAt(0.95).glow + poseAt(0.95).storageLight).toBe(0);
  });
});

describe('framing', () => {
  it('bounds the assembled core by the flange and the lens', () => {
    const b = posedBounds(poseAt(0));
    expect(b.min).toEqual([-DIM.flangeR, -DIM.flangeR, DIM.rear[0]]);
    expect(b.max).toEqual([DIM.flangeR, DIM.flangeR, DIM.barrel[1]]);
  });

  it('grows the bounds as the core comes apart and the storage chip lifts', () => {
    const a = posedBounds(poseAt(0));
    const b = posedBounds(poseAt(EXPLODED_PROGRESS));
    expect(b.max[2] - b.min[2]).toBeGreaterThan(2.5 * (a.max[2] - a.min[2]));
    expect(b.max[1]).toBeCloseTo(DIM.storageTop + DIM.storageLift, 6);
  });

  it('projects the box: face-on, turned and rolled', () => {
    const b = posedBounds(poseAt(0));
    const face = projectedSize(b, 0, 0);
    expect(face.w).toBeCloseTo(2 * DIM.flangeR, 6);
    expect(face.h).toBeCloseTo(2 * DIM.flangeR, 6);
    const side = projectedSize(b, 90, 0);
    expect(side.w).toBeCloseTo(b.max[2] - b.min[2], 6);
    const rolled = projectedSize(b, 90, 0, 90);
    expect(rolled.w).toBeCloseTo(side.h, 6);
    expect(rolled.h).toBeCloseTo(side.w, 6);
  });

  it('fits the box into a rectangle with the given fill', () => {
    const b = posedBounds(poseAt(EXPLODED_PROGRESS));
    const s = projectedSize(b, 60, 18);
    const scale = fitScale(b, 60, 18, 900, 400, 0.9);
    expect(scale).toBeCloseTo(Math.min(900 / s.w, 400 / s.h) * 0.9, 9);
    expect(s.w * scale).toBeLessThanOrEqual(900);
    expect(s.h * scale).toBeLessThanOrEqual(400);
  });
});
