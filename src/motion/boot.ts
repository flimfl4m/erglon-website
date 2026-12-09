// Site-wide motion, started once after first paint: smooth scrolling on fine pointers, the reticle cursor,
// the focus guard, and landing on a #hash. Nothing here runs under prefers-reduced-motion except the guard.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { setLenis, landHashOnLoad, targetY, scrollToY, refreshSoon } from './scroll';

gsap.registerPlugin(ScrollTrigger);

export const MQ = {
  motion: '(prefers-reduced-motion: no-preference)',
  reduced: '(prefers-reduced-motion: reduce)',
  desktop: '(min-width: 1024px)',
  fine: '(hover: hover) and (pointer: fine)',
};

export function bootMotion(): () => void {
  const cleanups: (() => void)[] = [];
  const mm = gsap.matchMedia();

  mm.add(`${MQ.motion} and ${MQ.fine}`, () => {
    let alive = true;
    let lenisOff: (() => void) | null = null;
    // Lenis smooths the wheel, so it waits for the visitor's first real input instead of loading with the page:
    // it is not needed before then, and stays out of the before-interaction budget.
    const INPUT = ['wheel', 'pointermove', 'pointerdown', 'keydown', 'touchstart'] as const;
    const stopListening = () => INPUT.forEach((t) => window.removeEventListener(t, onInput));
    function onInput(e: Event): void {
      // A motionless pointermove is the browser updating hover after the page moved, not the visitor.
      if (e.type === 'pointermove' && !(e as PointerEvent).movementX && !(e as PointerEvent).movementY) return;
      stopListening();
      void import('lenis').then(({ default: Lenis }) => {
        if (!alive) return;
        const lenis = new Lenis({ duration: 1.05, easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)), smoothWheel: true, autoRaf: false });
        setLenis(lenis);
        lenis.on('scroll', ScrollTrigger.update);
        const tick = (time: number) => lenis.raf(time * 1000);
        gsap.ticker.add(tick);
        gsap.ticker.lagSmoothing(0);
        lenisOff = () => {
          gsap.ticker.remove(tick);
          gsap.ticker.lagSmoothing(500, 33);
          lenis.destroy();
          setLenis(null);
        };
      });
    }
    INPUT.forEach((t) => window.addEventListener(t, onInput, { passive: true }));
    const cursor = startCursor();
    const magnets = startMagnets();
    return () => {
      alive = false;
      stopListening();
      lenisOff?.();
      cursor();
      magnets();
    };
  });

  cleanups.push(focusGuard());
  landHashOnLoad();
  void document.fonts?.ready.then(() => refreshSoon());

  return () => {
    mm.revert();
    cleanups.forEach((f) => f());
  };
}

/** A small reticle that follows the pointer and opens over interactive things. The native cursor stays. */
function startCursor(): () => void {
  const el = document.createElement('div');
  el.className = 'cursor';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<i></i><i></i><i></i><i></i>';
  document.body.appendChild(el);
  const x = gsap.quickTo(el, 'x', { duration: 0.18, ease: 'power3.out' });
  const y = gsap.quickTo(el, 'y', { duration: 0.18, ease: 'power3.out' });
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    el.classList.add('is-on');
    x(e.clientX);
    y(e.clientY);
    const t = e.target as Element | null;
    el.classList.toggle('is-hover', !!t?.closest?.('a, button, [role="button"], input, select, textarea, label, summary'));
  };
  const onLeave = () => el.classList.remove('is-on');
  window.addEventListener('pointermove', onMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);
  return () => {
    window.removeEventListener('pointermove', onMove);
    document.documentElement.removeEventListener('pointerleave', onLeave);
    el.remove();
  };
}

/** Primary and call buttons lean towards the pointer, at most 8 px, and spring back when it leaves. */
const MAGNETIC = '.btn--primary, .btn[href^="tel:"]';
const PULL = 8;

function startMagnets(): () => void {
  let current: HTMLElement | null = null;
  let mx: gsap.QuickToFunc | null = null;
  let my: gsap.QuickToFunc | null = null;
  const release = (el: HTMLElement) => gsap.to(el, { x: 0, y: 0, duration: 0.7, ease: 'elastic.out(1, 0.45)', overwrite: true });
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const el = (e.target as Element | null)?.closest?.<HTMLElement>(MAGNETIC) ?? null;
    if (el !== current) {
      if (current) release(current);
      current = el;
      mx = el ? gsap.quickTo(el, 'x', { duration: 0.35, ease: 'power3.out' }) : null;
      my = el ? gsap.quickTo(el, 'y', { duration: 0.35, ease: 'power3.out' }) : null;
    }
    if (!current || !mx || !my) return;
    // Measure from where the button sits at rest (the box moves with the pull).
    const r = current.getBoundingClientRect();
    const cx = r.left + r.width / 2 - Number(gsap.getProperty(current, 'x'));
    const cy = r.top + r.height / 2 - Number(gsap.getProperty(current, 'y'));
    const clamp = gsap.utils.clamp(-PULL, PULL);
    mx(clamp((e.clientX - cx) * 0.22));
    my(clamp((e.clientY - cy) * 0.35));
  };
  const onLeave = () => {
    if (current) release(current);
    current = mx = my = null;
  };
  window.addEventListener('pointermove', onMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);
  return () => {
    window.removeEventListener('pointermove', onMove);
    document.documentElement.removeEventListener('pointerleave', onLeave);
    document.querySelectorAll<HTMLElement>(MAGNETIC).forEach((el) => gsap.set(el, { clearProps: 'transform' }));
  };
}

/** Keyboard focus never hides under the fixed header, and focusing content still waiting to be revealed shows it. */
function focusGuard(): () => void {
  const onFocus = (e: FocusEvent) => {
    const t = e.target as HTMLElement | null;
    if (!t || !t.matches?.(':focus-visible')) return;
    t.closest<HTMLElement>('[data-reveal]')?.style.setProperty('opacity', '1');
    const pending = t.closest<HTMLElement>('[data-reveal]');
    if (pending) gsap.set(pending, { opacity: 1, y: 0, clearProps: 'transform' });
    if (t.closest('.site-header, .mmenu, dialog, .action-bar, .suggest')) return;
    const header = document.querySelector('.site-header')?.getBoundingClientRect().height ?? 72;
    const r = t.getBoundingClientRect();
    if (r.top < header + 8) scrollToY(Math.max(0, targetY(t) - 16), true);
    else if (r.bottom > window.innerHeight - 8) scrollToY(window.scrollY + (r.bottom - window.innerHeight) + 96, true);
  };
  document.addEventListener('focusin', onFocus);
  return () => document.removeEventListener('focusin', onFocus);
}
