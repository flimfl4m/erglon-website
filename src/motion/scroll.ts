// Scrolling that works the same with Lenis (fine pointers) and native scrolling (touch, reduced motion).
import type Lenis from 'lenis';

let lenis: Lenis | null = null;
let refreshTimer = 0;

export function setLenis(l: Lenis | null): void {
  lenis = l;
}

export function getLenis(): Lenis | null {
  return lenis;
}

export function scrollToY(y: number, immediate = true): void {
  if (lenis) lenis.scrollTo(y, { immediate, force: true });
  else window.scrollTo({ top: y, behavior: immediate ? 'instant' : 'smooth' });
}

/** Scroll so the element sits below the header (each target sets scroll-margin-top). */
export function targetY(el: Element): number {
  const margin = parseFloat(getComputedStyle(el).scrollMarginTop || '0') || 0;
  return Math.max(0, el.getBoundingClientRect().top + window.scrollY - margin);
}

export function scrollToHash(hash: string, immediate = false): boolean {
  let id = hash.replace(/^#/, '');
  try {
    id = decodeURIComponent(id);
  } catch {
    /* keep */
  }
  const el = id ? document.getElementById(id) : null;
  if (!el) return false;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  scrollToY(targetY(el), immediate || reduced);
  return true;
}

/** Debounced ScrollTrigger refresh (a refresh in the middle of a native smooth scroll cancels it). */
export function refreshSoon(delay = 80): void {
  window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => {
    void import('gsap/ScrollTrigger').then(({ ScrollTrigger }) => ScrollTrigger.refresh());
  }, delay);
}

export function afterNavigate(o: { hash?: string; restore?: number }): void {
  if (o.restore !== undefined) scrollToY(o.restore);
  else if (o.hash && scrollToHash(o.hash, true)) {
    /* landed */
  } else scrollToY(0);
  refreshSoon();
}

/**
 * First load with a #hash: the layout keeps settling (fonts, images, pinned sections), so land on the
 * target again after each change for about three seconds, and stop as soon as the visitor scrolls.
 */
export function landHashOnLoad(): void {
  const hash = location.hash;
  if (!hash || hash.length < 2) return;
  let stopped = false;
  const stop = () => {
    stopped = true;
  };
  ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach((t) => window.addEventListener(t, stop, { once: true, passive: true }));
  const until = performance.now() + 3000;
  const land = () => {
    if (stopped || performance.now() > until) return;
    scrollToHash(hash, true);
  };
  land();
  void import('gsap/ScrollTrigger').then(({ ScrollTrigger }) => {
    ScrollTrigger.addEventListener('refresh', land);
    window.setTimeout(() => ScrollTrigger.removeEventListener('refresh', land), 3200);
  });
  void document.fonts?.ready.then(land);
  window.addEventListener('load', land, { once: true });
}
