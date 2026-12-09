// The TruVision 640 PRO camera core, built in code from primitives (no model files), in millimetres, after the
// product photos (A2546, A2547, A2525, A2539) and the exploded render A2575: a 21 mm silver anodised body with
// slots, a round flange, a black front frame with a square window and four socket-head screws, a black knurled
// lens barrel with coated germanium elements, and three green boards: detector, processing, rear (connectors).
// z is the optical axis (+ towards the scene), y is up. Seven groups, front to back.
import * as THREE from 'three';
import { DIM } from './frame';
import type { PartKey, Pose } from './pose';
import { boardTextures, brushedTexture, pinTexture } from './textures';

export interface CoreModel {
  root: THREE.Group;
  anchors: Record<PartKey, THREE.Object3D>;
  apply(pose: Pose): void;
  dispose(): void;
}

const TAU = Math.PI * 2;
const LINE = 0xa9bcd4;
const CYAN = 0x46d2ff;
// The detector warming up: the thermal palette the site uses for heat (indigo → magenta → orange → yellow).
const RAMP = [0x12052a, 0x5a1a8a, 0xc2337a, 0xf08a35, 0xffd76a].map((c) => new THREE.Color(c));

function ramp(t: number, out: THREE.Color): THREE.Color {
  const x = Math.min(0.9999, Math.max(0, t)) * (RAMP.length - 1);
  const i = Math.floor(x);
  return out.copy(RAMP[i]).lerp(RAMP[i + 1], x - i);
}

export function buildCore(): CoreModel {
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T): T => {
    owned.push(x);
    return x;
  };

  // ---------- textures and materials ----------
  const brushed = own(brushedTexture());
  const pins = own(pinTexture());
  const boards = [11, 23, 37].map((seed) => {
    const t = boardTextures(seed);
    own(t.map);
    own(t.orm);
    return t;
  });

  const std = (p: THREE.MeshStandardMaterialParameters) =>
    own(new THREE.MeshStandardMaterial({ polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, ...p }));
  const black = std({ color: 0x17191d, metalness: 0.55, roughness: 0.42 });
  const screwMat = std({ color: 0x1b1d21, metalness: 0.85, roughness: 0.3 });
  const socketMat = std({ color: 0x050607, metalness: 0.2, roughness: 0.9 });
  const holeMat = std({ color: 0x050607, metalness: 0.1, roughness: 0.95 });
  const chipMat = std({ color: 0x111316, metalness: 0.25, roughness: 0.36 });
  const ceramicMat = std({ color: 0xcdbb93, metalness: 0.05, roughness: 0.55 });
  const packageMat = std({ color: 0x3a3632, metalness: 0.35, roughness: 0.5 });
  const edgeMat = std({ color: 0x1b5236, metalness: 0.1, roughness: 0.6 });
  const goldMat = std({ color: 0xc9a457, metalness: 1, roughness: 0.3 });
  const plasticMat = std({ color: 0x101113, metalness: 0.05, roughness: 0.6 });
  const pinMat = std({ map: pins, metalness: 0.85, roughness: 0.35 });
  const bladeMat = std({ color: 0x2a2e35, metalness: 0.75, roughness: 0.32 });
  // Boards: the circuit texture on the faces, plain solder mask on the thin edges.
  const boardMat = boards.map((t) => {
    const face = std({ map: t.map, roughnessMap: t.orm, metalnessMap: t.orm, roughness: 1, metalness: 1 });
    return [edgeMat, edgeMat, edgeMat, edgeMat, face, face];
  });
  const storageMat = std({ color: 0x111316, metalness: 0.25, roughness: 0.36, emissive: CYAN, emissiveIntensity: 0 });
  // The body fades to its edges during PROCESS, so its materials can be transparent.
  const shellMats = [
    std({ color: 0xb6bcc5, metalness: 0.9, roughness: 1, roughnessMap: brushed, transparent: true }),
    std({ color: 0x0a0c0f, metalness: 0.4, roughness: 0.75, transparent: true }),
    std({ color: 0xc4c9d0, metalness: 0.95, roughness: 0.34, transparent: true }),
    std({ color: 0x23262b, metalness: 0.5, roughness: 0.6, transparent: true }),
  ];
  const [bodySilver, bodyInner, flangeMat, slotMat] = shellMats;
  const glassMat = own(
    new THREE.MeshPhysicalMaterial({
      color: 0x10131a,
      metalness: 0.35,
      roughness: 0.1,
      iridescence: 1,
      iridescenceIOR: 1.6,
      iridescenceThicknessMinimum: 200,
      iridescenceThicknessMaximum: 520,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.6,
    }),
  );
  const dieMat = own(
    new THREE.MeshPhysicalMaterial({
      color: 0x1a1030,
      metalness: 0.5,
      roughness: 0.18,
      iridescence: 0.9,
      iridescenceIOR: 1.5,
      iridescenceThicknessMinimum: 300,
      iridescenceThicknessMaximum: 700,
      emissive: 0x000000,
      emissiveIntensity: 0,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    }),
  );
  const lineMat = own(new THREE.LineBasicMaterial({ color: LINE, transparent: true, opacity: 0.26 }));
  const bodyLineMat = own(new THREE.LineBasicMaterial({ color: LINE, transparent: true, opacity: 0.26 }));
  const storageLineMat = own(new THREE.LineBasicMaterial({ color: LINE, transparent: true, opacity: 0.26 }));

  // ---------- geometry helpers ----------
  const geo = <T extends THREE.BufferGeometry>(g: T): T => own(g);
  const box = (w: number, h: number, d: number) => geo(new THREE.BoxGeometry(w, h, d));
  const cylZ = (r: number, len: number, seg: number) => geo(new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2));
  const circle = (r: number) => {
    const p = new THREE.Path();
    p.absarc(0, 0, r, 0, TAU, true);
    return p;
  };
  /** A flat ring from z = 0 to depth. */
  const ringZ = (rOut: number, rIn: number, depth: number, seg = 48) => {
    const s = new THREE.Shape();
    s.absarc(0, 0, rOut, 0, TAU, false);
    s.holes.push(circle(rIn));
    return geo(new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: seg }));
  };
  const roundedRect = <T extends THREE.Path>(shape: T, w: number, h: number, r: number): T => {
    const x = -w / 2, y = -h / 2;
    shape.moveTo(x + r, y);
    shape.lineTo(x + w - r, y);
    shape.quadraticCurveTo(x + w, y, x + w, y + r);
    shape.lineTo(x + w, y + h - r);
    shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    shape.lineTo(x + r, y + h);
    shape.quadraticCurveTo(x, y + h, x, y + h - r);
    shape.lineTo(x, y + r);
    shape.quadraticCurveTo(x, y, x + r, y);
    return shape;
  };

  const mesh = (g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0, lines: THREE.LineBasicMaterial | null = lineMat, threshold = 30) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    if (lines) o.add(new THREE.LineSegments(geo(new THREE.EdgesGeometry(g, threshold)), lines));
    return o;
  };
  const group = (...children: THREE.Object3D[]) => {
    const g = new THREE.Group();
    g.add(...children);
    return g;
  };
  const anchor = (parent: THREE.Object3D, x: number, y: number, z: number) => {
    const a = new THREE.Object3D();
    a.position.set(x, y, z);
    parent.add(a);
    return a;
  };

  // ---------- 1 · lens barrel and lens elements ----------
  const knurl = (() => {
    const N = 56;
    const s = new THREE.Shape();
    for (let i = 0; i <= 2 * N; i++) {
      const a = (i / (2 * N)) * TAU;
      const r = i % 2 ? 7.14 : 7.44;
      if (i === 0) s.moveTo(r * Math.cos(a), r * Math.sin(a));
      else s.lineTo(r * Math.cos(a), r * Math.sin(a));
    }
    s.holes.push(circle(5.6));
    return geo(new THREE.ExtrudeGeometry(s, { depth: 5, bevelEnabled: false, curveSegments: 32 }));
  })();
  const barrel = group(
    mesh(ringZ(7.0, 5.6, 1.7), black, 0, 0, DIM.barrel[0]),
    mesh(knurl, black, 0, 0, 12.5, null),
    mesh(ringZ(7.2, 5.6, 1.7), black, 0, 0, 17.5),
    mesh(ringZ(7.0, 5.2, 0.8), black, 0, 0, 19.2),
  );
  const lensGeo = (() => {
    const R = 5.3, e = 0.35, sagF = 0.55, sagB = 0.3, pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 10; i++) {
      const r = (R * i) / 10;
      pts.push(new THREE.Vector2(r, e + sagF * (1 - (r / R) ** 2)));
    }
    for (let i = 10; i >= 0; i--) {
      const r = (R * i) / 10;
      pts.push(new THREE.Vector2(r, -e - sagB * (1 - (r / R) ** 2)));
    }
    // Lathe points run outwards on the front face and back in on the rear one: reverse so the faces point out.
    return geo(new THREE.LatheGeometry(pts.reverse(), 40).rotateX(Math.PI / 2));
  })();
  const ELEMENT_Z = [18.4, 15.9, 13.4];
  const elements = ELEMENT_Z.map((z) => mesh(lensGeo, glassMat, 0, 0, z, lineMat, 40));

  // ---------- 2 · front frame with the square window, and the shutter ----------
  const frameGeo = (() => {
    const s = roundedRect(new THREE.Shape(), 21, 21, 1.0);
    s.holes.push(roundedRect(new THREE.Path(), 9.4, 9.4, 0.7));
    return geo(new THREE.ExtrudeGeometry(s, { depth: DIM.frame[1] - DIM.frame[0], bevelEnabled: false, curveSegments: 3 }));
  })();
  const frame = group(mesh(frameGeo, black, 0, 0, DIM.frame[0], lineMat, 35), mesh(box(9.0, 4.4, 0.25), bladeMat, 0, 2.3, 9.3));
  const holeGeo = geo(new THREE.CircleGeometry(1.0, 20));
  for (const [x, y] of [
    [8.3, 8.3],
    [-8.3, 8.3],
    [8.3, -8.3],
    [-8.3, -8.3],
  ])
    frame.add(mesh(holeGeo, holeMat, x, y, DIM.frame[1] + 0.02, null));

  // ---------- socket-head screws (body group, but they travel with the frame) ----------
  const headGeo = cylZ(1.45, 1.5, 20);
  const socketGeo = cylZ(0.7, 0.42, 6);
  const shankGeo = cylZ(0.8, 6, 10);
  const screws = [
    [8.3, 8.3],
    [-8.3, 8.3],
    [8.3, -8.3],
    [-8.3, -8.3],
  ].map(([x, y]) => {
    const s = group(mesh(headGeo, screwMat, 0, 0, 0.75), mesh(socketGeo, socketMat, 0, 0, 1.35, null), mesh(shankGeo, screwMat, 0, 0, -3, null));
    s.position.set(x, y, DIM.frame[1]);
    return s;
  });

  // ---------- 3 · detector package on its board ----------
  const detector = group(
    mesh(box(13, 13, 0.9), boardMat[1], 0, 0, 3.45),
    mesh(box(11, 11, 1.0), packageMat, 0, 0, 4.4),
    mesh(box(9.6, 8.0, 0.4), goldMat, 0, 0, 5.1),
    mesh(box(8.4, 6.8, 0.25), dieMat, 0, 0, 5.425),
  );

  // ---------- 7 · body shell, flange (and the screws above) ----------
  const L = DIM.body[0] + 15.6; // the shell runs from the back to the flange
  const shellLen = 15.6;
  const shellZ = DIM.body[0] + shellLen / 2;
  const S = bodySilver, I = bodyInner;
  const body = group(
    mesh(box(21, 1.2, shellLen), [S, S, S, I, S, S], 0, 9.9, shellZ, bodyLineMat),
    mesh(box(21, 1.2, shellLen), [S, S, I, S, S, S], 0, -9.9, shellZ, bodyLineMat),
    mesh(box(1.2, 18.6, shellLen), [I, S, S, S, S, S], -9.9, 0, shellZ, bodyLineMat),
    mesh(box(1.2, 18.6, shellLen), [S, I, S, S, S, S], 9.9, 0, shellZ, bodyLineMat),
    mesh(ringZ(DIM.flangeR, 9.6, 1.4), flangeMat, 0, 0, L, bodyLineMat, 35),
    mesh(ringZ(DIM.flangeR - 0.5, DIM.flangeR - 1.6, 0.12), slotMat, 0, 0, L + 1.4, null),
  );
  const slotTop = box(0.9, 0.08, 10.5);
  for (const x of [-4.2, 0, 4.2]) body.add(mesh(slotTop, slotMat, x, 10.54, -1.4, bodyLineMat));
  const slotSide = box(0.08, 12, 1.0);
  for (const z of [-4.6, -1.2]) for (const x of [10.54, -10.54]) body.add(mesh(slotSide, slotMat, x, 0, z, bodyLineMat));

  // ---------- 4 · processing board with its chips, 5 · storage chip ----------
  const passiveGeo = box(1.0, 0.5, 0.45);
  const passives = own(new THREE.InstancedMesh(passiveGeo, ceramicMat, 16));
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 16; i++) {
    const [x, y] = i < 8 ? [1.4, -7.2 + i * 1.05] : [-7.6 + (i - 8) * 1.1, -7.6];
    passives.setMatrixAt(i, m4.makeTranslation(x, y, -1.275));
  }
  const isp = group(
    mesh(box(17.4, 17.4, 1.0), boardMat[0], 0, 0, -2.0),
    mesh(box(7.4, 7.4, 1.1), chipMat, -3.6, -3.0, -0.95),
    mesh(box(3.2, 3.2, 0.8), chipMat, 4.6, -5.0, -1.1),
    mesh(box(2.6, 1.8, 0.7), chipMat, -5.8, 5.6, -1.15),
    passives,
  );
  const storage = group(mesh(box(6.2, 4.8, 0.95), storageMat, 3.4, 4.6, -1.025, storageLineMat));

  // ---------- 6 · rear board with its connectors ----------
  const housing = box(12, 2.6, 1.6);
  const pinStrip = box(11, 1.3, 0.06);
  const rear = group(mesh(box(17.4, 17.4, 1.0), boardMat[2], 0, 0, -8.1), mesh(box(2.4, 2.4, 0.7), chipMat, -6.2, 0, -7.25), mesh(box(2.4, 2.4, 0.7), chipMat, 6.2, 0, -7.25));
  for (const y of [4.6, -4.6]) {
    rear.add(mesh(housing, plasticMat, 0, y, -6.8), mesh(pinStrip, pinMat, 0, y, -5.97, null));
    rear.add(mesh(housing, plasticMat, 0, y, -9.4), mesh(pinStrip, pinMat, 0, y, -10.23, null));
  }

  const root = new THREE.Group();
  root.add(barrel, ...elements, frame, ...screws, detector, body, isp, storage, rear);

  const anchors: Record<PartKey, THREE.Object3D> = {
    optics: anchor(barrel, 0, 7.45, 15.0),
    shutter: anchor(frame, 0, -10.5, 9.6),
    detector: anchor(detector, 0, 5.5, 4.4),
    isp: anchor(isp, -3.6, -8.7, -2.0),
    storage: anchor(storage, 3.4, 7.0, -0.55),
    interfaces: anchor(rear, 0, -8.7, -8.1),
    body: anchor(body, -3.0, 10.5, -2.0),
  };

  const glow = new THREE.Color();
  const lineBase = new THREE.Color(LINE);
  const cyan = new THREE.Color(CYAN);

  function apply(pose: Pose): void {
    barrel.position.z = pose.barrel;
    elements.forEach((e, i) => (e.position.z = ELEMENT_Z[i] + pose.elements[i]));
    for (const s of screws) {
      s.position.z = DIM.frame[1] + pose.screws;
      s.rotation.z = pose.screwTurn * TAU;
    }
    frame.position.z = pose.frame;
    detector.position.z = pose.detector;
    body.position.z = pose.body;
    isp.position.z = pose.isp;
    storage.position.set(0, DIM.storageLift * pose.storageLift, pose.isp + 1.5 * pose.storageLift);
    rear.position.z = pose.rear;

    for (const m of shellMats) {
      m.opacity = pose.shell;
      m.depthWrite = pose.shell > 0.98;
      m.visible = pose.shell > 0.004;
    }
    bodyLineMat.opacity = 0.26 + 0.42 * (1 - pose.shell);

    dieMat.emissive.copy(ramp(0.66 * pose.glow, glow));
    dieMat.emissiveIntensity = 0.95 * pose.glow;
    // Lit, not luminous: a faint glow in the package and a bright outline.
    storageMat.emissiveIntensity = 0.1 * pose.storageLight;
    storageLineMat.color.copy(lineBase).lerp(cyan, pose.storageLight);
    storageLineMat.opacity = 0.26 + 0.74 * pose.storageLight;
  }

  return {
    root,
    anchors,
    apply,
    dispose: () => owned.forEach((o) => o.dispose()),
  };
}
