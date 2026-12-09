import { useEffect, useRef } from 'react';
import type { HeadCtx, PageProps } from '../lib/types';
import type { CoreStage } from '../three/core/stage';
import type { Pose } from '../three/core/pose';

export function head(_ctx: HeadCtx) {
  return { title: 'Core render | ERGLON', noindex: true, alternates: [] };
}

type View = 'assembled' | 'exploded';

declare global {
  interface Window {
    __core?: {
      ready: boolean;
      render(view: View, w: number, h: number): Promise<string>;
      stats(): { triangles: number; calls: number; textures: number; geometries: number };
    };
  }
}

/**
 * Development only (served by the Vite dev server, never built): scripts/render-core.mjs opens this page in headless
 * Chromium and calls window.__core.render() for the stills: the assembled core (the hero, the Open Graph image) and
 * the exploded one with its parts numbered 1–7 (the still tier, beside the numbered list), on a transparent ground.
 */
export default function CoreRender(_props: PageProps) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stage: CoreStage | null = null;
    let gone = false;
    void Promise.all([import('../three/core/stage'), import('../three/core/pose'), import('../three/core/frame')]).then(([S, P, F]) => {
      if (gone || !host.current) return;
      stage = S.createStage(host.current, { preserveDrawingBuffer: true });
      if (!stage) throw new Error('WebGL is not available');
      const mono = getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim() || 'monospace';
      window.__core = {
        ready: true,
        stats: () => stage!.stats(),
        async render(view, w, h) {
          const s = stage!;
          await document.fonts.load(`600 24px ${mono}`);
          s.resize(w, h, 1);
          s.setExtra(0, 0);
          const pose = P.poseAt(view === 'assembled' ? 0 : P.EXPLODED_PROGRESS);
          s.setPose(pose);
          const rect = view === 'assembled' ? { x: 0, y: 0, w, h } : { x: w * 0.05, y: h * 0.2, w: w * 0.9, h: h * 0.6 };
          s.setFraming({ rect, fill: view === 'assembled' ? F.HERO_FILL : 0.97, cap: Infinity });
          s.render();
          const out = document.createElement('canvas');
          out.width = w;
          out.height = h;
          const ctx = out.getContext('2d')!;
          ctx.drawImage(s.canvas, 0, 0, w, h);
          if (view === 'exploded') markers(ctx, s, pose, w, h, mono, P);
          return out.toDataURL('image/png');
        },
      };
    });
    return () => {
      gone = true;
      stage?.dispose();
      delete window.__core;
    };
  }, []);

  return (
    <div className="core-render" data-core-render="">
      <h1 className="sr-only" tabIndex={-1}>
        Core render
      </h1>
      <div ref={host} style={{ position: 'fixed', left: 0, top: 0, zIndex: 1000 }} />
    </div>
  );
}

/** Numbers 1–7 beside the parts, with leader lines, matching the numbered list next to the still. */
function markers(
  ctx: CanvasRenderingContext2D,
  s: CoreStage,
  pose: Pose,
  w: number,
  h: number,
  mono: string,
  P: typeof import('../three/core/pose'),
) {
  const k = w / 1600;
  const cyan = '#3fc7f0';
  P.PART_KEYS.forEach((key, i) => {
    if (pose.labels[key] < 0.5) return;
    const a = s.project(key);
    const up = P.LABEL_SIDE[key] === 'up';
    const mx = a.x;
    const my = a.y + (up ? -1 : 1) * h * 0.13;
    ctx.strokeStyle = cyan;
    ctx.lineWidth = 1.5 * k;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(mx, my + (up ? 1 : -1) * 22 * k);
    ctx.stroke();
    ctx.fillStyle = cyan;
    ctx.beginPath();
    ctx.arc(a.x, a.y, 4 * k, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(5, 8, 13, 0.88)';
    ctx.beginPath();
    ctx.arc(mx, my, 22 * k, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2 * k;
    ctx.stroke();
    ctx.fillStyle = '#f2f6fa';
    ctx.font = `600 ${Math.round(24 * k)}px ${mono}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), mx, my + 1 * k);
  });
}
