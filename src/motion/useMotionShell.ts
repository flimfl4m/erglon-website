import { useEffect, type RefObject } from 'react';

/** Starts site-wide motion once (after first paint) and the page's reveals after every page change. */
export function useMotionShell(main: RefObject<HTMLElement | null>, pageKey: number): void {
  useEffect(() => {
    let cleanup: () => void = () => {};
    let cancelled = false;
    const start = () => {
      void import('./boot').then((m) => {
        if (!cancelled) cleanup = m.bootMotion();
      });
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(start, { timeout: 1200 });
    else window.setTimeout(start, 150);
    return () => {
      cancelled = true;
      cleanup();
    };
  }, []);

  useEffect(() => {
    let cleanup: () => void = () => {};
    let cancelled = false;
    const el = main.current;
    if (!el) return;
    void import('./reveal').then((m) => {
      if (!cancelled) cleanup = m.initPageMotion(el);
    });
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [main, pageKey]);
}
