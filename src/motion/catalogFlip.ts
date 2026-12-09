// The catalogue filter, animated with Flip (loaded by Products.tsx when the chips are first used).
import { gsap } from 'gsap';
import { Flip } from 'gsap/Flip';
import { applyFilter } from './catalogFilter';

gsap.registerPlugin(Flip);

export function filterAnimated(root: HTMLElement, filter: string): void {
  const state = Flip.getState([...root.querySelectorAll<HTMLElement>('[data-cat]'), ...root.querySelectorAll<HTMLElement>('.pub-card')]);
  applyFilter(root, filter);
  Flip.from(state, {
    duration: 0.55,
    ease: 'expo.out',
    absolute: true,
    nested: true,
    onEnter: (els) => gsap.fromTo(els, { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.5, ease: 'expo.out', stagger: 0.03 }),
    onLeave: (els) => gsap.to(els, { opacity: 0, duration: 0.2 }),
  });
}
