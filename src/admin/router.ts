// Hash routes (/admin/#/products/12). A screen with unsaved changes can ask before the user leaves it.
import { useEffect, useRef, useState } from 'react';

export function currentPath(): string {
  const h = window.location.hash.replace(/^#/, '');
  return h.startsWith('/') ? h : '/';
}

const LEAVE = 'You have unsaved changes. Leave without saving them?';
/** One function per mounted useLeaveWarning: true while that part of the screen has unsaved changes. */
const guards = new Set<() => boolean>();
/** Set by navigate() so the hashchange it causes isn't asked about twice. */
let skip = false;
/** When the app last moved to another screen; the new screen's heading takes focus (takeFocusRequest). */
let focusAt = 0;
const FOCUS_WINDOW_MS = 5000;

/** True while any part of the screen has unsaved changes. */
export function hasUnsavedChanges(): boolean {
  return [...guards].some((g) => g());
}

function mayLeave(): boolean {
  return !hasUnsavedChanges() || window.confirm(LEAVE);
}

/**
 * True once after a move to another screen (not on the first load, not between tabs of one editor), then false
 * until the next move. A request older than 5 seconds has lapsed: the screen took too long, the user is elsewhere.
 */
export function takeFocusRequest(): boolean {
  const fresh = focusAt > 0 && Date.now() - focusAt < FOCUS_WINDOW_MS;
  focusAt = 0;
  return fresh;
}

/** Go to a route. `force` skips the unsaved-changes question (moving between tabs of one editor, after a save). */
export function navigate(path: string, opts: { replace?: boolean; force?: boolean } = {}): void {
  if (path === currentPath()) return;
  if (!opts.force && !mayLeave()) return;
  skip = true;
  if (opts.replace) {
    window.history.replaceState(null, '', `#${path}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = path;
  }
}

export function usePath(): string {
  const [path, setPath] = useState(currentPath);
  useEffect(() => {
    let last = currentPath();
    const on = () => {
      const next = currentPath();
      const skipped = skip;
      skip = false;
      if (next === last) return;
      if (!skipped && !mayLeave()) {
        window.history.replaceState(null, '', `#${last}`);
        return;
      }
      const sameScreen = next.split('/').slice(0, 3).join('/') === last.split('/').slice(0, 3).join('/');
      last = next;
      if (!sameScreen) focusAt = Date.now();
      setPath(next);
      if (!sameScreen) window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return path;
}

/**
 * While mounted, leaving (links, back button, closing the tab) asks first whenever `dirty` is true. Several can be
 * mounted at once (a list and the form open below it): leaving asks when any of them is dirty.
 */
export function useLeaveWarning(dirty: boolean): void {
  const ref = useRef(dirty);
  useEffect(() => {
    ref.current = dirty;
  }, [dirty]);
  useEffect(() => {
    const fn = () => ref.current;
    guards.add(fn);
    const onUnload = (e: BeforeUnloadEvent) => {
      if (ref.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      guards.delete(fn);
    };
  }, []);
}
