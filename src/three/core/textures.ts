// Procedural textures for the core, drawn on canvases (no image files; none larger than 512 px).
import * as THREE from 'three';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

/** A small deterministic random generator, so every render of the boards is the same. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const GOLD = '#d2a84f';

/**
 * A circuit board: green solder mask, copper traces under it, gold pads and vias, plated mounting holes.
 * `map` is the colour; `orm` carries roughness (green channel) and metalness (blue channel) for the gold.
 */
export function boardTextures(seed: number): { map: THREE.CanvasTexture; orm: THREE.CanvasTexture } {
  const S = 512;
  const [c, ctx] = canvas(S, S);
  const [o, octx] = canvas(S, S);
  const r = rng(seed);

  ctx.fillStyle = '#1d5b3b';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 2200; i++) {
    ctx.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(r() * S, r() * S, 2, 2);
  }
  // Mask: rough, not metallic.
  octx.fillStyle = 'rgb(0,150,0)';
  octx.fillRect(0, 0, S, S);

  // Traces: right-angled runs with 45° corners, a shade lighter (copper under the mask).
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < 34; i++) {
    ctx.strokeStyle = r() > 0.4 ? '#2a774d' : '#24694a';
    ctx.lineWidth = 2 + Math.floor(r() * 3);
    ctx.beginPath();
    let x = 40 + r() * (S - 80);
    let y = 40 + r() * (S - 80);
    ctx.moveTo(x, y);
    for (let k = 0; k < 3; k++) {
      const len = 30 + r() * 120;
      const dir = Math.floor(r() * 4);
      const dx = [1, 0, -1, 0][dir] * len;
      const dy = [0, 1, 0, -1][dir] * len;
      const bend = (r() - 0.5) * 40;
      x = Math.min(S - 30, Math.max(30, x + dx + (dx ? 0 : bend)));
      y = Math.min(S - 30, Math.max(30, y + dy + (dy ? 0 : bend)));
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const pad = (x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = GOLD;
    ctx.fillRect(x, y, w, h);
    octx.fillStyle = 'rgb(0,70,255)';
    octx.fillRect(x, y, w, h);
  };
  const ring = (x: number, y: number, rad: number, hole: number) => {
    ctx.fillStyle = GOLD;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
    octx.fillStyle = 'rgb(0,70,255)';
    octx.beginPath();
    octx.arc(x, y, rad, 0, Math.PI * 2);
    octx.fill();
    ctx.fillStyle = '#07090b';
    ctx.beginPath();
    ctx.arc(x, y, hole, 0, Math.PI * 2);
    ctx.fill();
  };

  // Edge pads along two sides, SMD pad pairs, vias, and plated holes in the corners.
  for (let i = 0; i < 14; i++) {
    pad(70 + i * 27, 10, 14, 22);
    pad(70 + i * 27, S - 32, 14, 22);
  }
  for (let i = 0; i < 26; i++) {
    const x = 60 + r() * (S - 120);
    const y = 60 + r() * (S - 120);
    const vertical = r() > 0.5;
    pad(x, y, vertical ? 8 : 12, vertical ? 12 : 8);
    pad(x + (vertical ? 0 : 18), y + (vertical ? 18 : 0), vertical ? 8 : 12, vertical ? 12 : 8);
  }
  for (let i = 0; i < 40; i++) ring(30 + r() * (S - 60), 30 + r() * (S - 60), 4, 1.6);
  for (const [x, y] of [
    [26, 26],
    [S - 26, 26],
    [26, S - 26],
    [S - 26, S - 26],
  ])
    ring(x, y, 16, 8);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const orm = new THREE.CanvasTexture(o);
  return { map, orm };
}

/** Gold contact pins of a board-to-board connector: stripes along the strip. */
export function pinTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 16);
  ctx.fillStyle = '#16181b';
  ctx.fillRect(0, 0, 256, 16);
  ctx.fillStyle = GOLD;
  for (let x = 2; x < 256; x += 8) ctx.fillRect(x, 2, 4, 12);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A soft round shadow, dark in the middle and clear at the rim. */
export function shadowTexture(): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = canvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.75)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.42)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return new THREE.CanvasTexture(c);
}

/** Fine brushing for the anodised body: a roughness map with streaks along one direction. */
export function brushedTexture(): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = canvas(S, S);
  const r = rng(7);
  ctx.fillStyle = 'rgb(0,118,0)';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 900; i++) {
    const v = 108 + Math.floor(r() * 22);
    ctx.fillStyle = `rgb(0,${v},0)`;
    ctx.fillRect(0, r() * S, S, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
