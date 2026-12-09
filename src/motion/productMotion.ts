// Product details: specification rows reveal in a quick stagger; the field-of-view cone draws itself and
// its angles count up to the stored values. Tables never animate. Nothing moves under reduced motion.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin';

gsap.registerPlugin(ScrollTrigger, DrawSVGPlugin);

export function productMotion(root: HTMLElement): () => void {
  const mm = gsap.matchMedia(root);
  mm.add('(prefers-reduced-motion: no-preference)', () => {
    root.querySelectorAll<HTMLElement>('.pub-spec-group').forEach((g) => {
      const rows = g.querySelectorAll('tr');
      if (g.getBoundingClientRect().top < innerHeight * 0.9) return;
      gsap.from(rows, { opacity: 0, x: -8, duration: 0.45, ease: 'expo.out', stagger: 0.025, scrollTrigger: { trigger: g, start: 'top 88%', once: true } });
    });
    root.querySelectorAll<SVGElement>('[data-fov] svg').forEach((svg) => {
      const lines = svg.querySelectorAll('[data-draw]');
      const nums = svg.closest('[data-fov]')?.querySelectorAll<HTMLElement>('[data-count]') ?? [];
      const tl = gsap.timeline({ scrollTrigger: { trigger: svg, start: 'top 85%', once: true } });
      tl.from(lines, { drawSVG: 0, duration: 1.1, ease: 'power2.inOut', stagger: 0.12 });
      nums.forEach((el) => {
        const end = parseFloat(el.dataset.count || '0');
        const decimals = (el.dataset.count?.split('.')[1] ?? '').length;
        const text = el.textContent;
        const obj = { v: 0 };
        tl.to(obj, {
          v: end,
          duration: 1.1,
          ease: 'power2.out',
          onUpdate: () => {
            el.textContent = `${obj.v.toFixed(decimals)}°`;
          },
          onComplete: () => {
            el.textContent = text;
          },
        }, 0.2);
      });
    });
  });
  return () => mm.revert();
}
