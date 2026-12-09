// The page-change sheet: a dark panel with a scan line sweeps down over the old page, the new page swaps in
// under it, and the panel carries on down and away. Back/forward get a quick fade. Nothing under reduced motion.
//
// The sheet runs on the Web Animations API, not GSAP: browsers play a transform or opacity animation on the
// compositor, so it keeps moving while the main thread loads the next route, renders it and sets up its motion
// (tasks of 100–250 ms on a mid-range phone). A GSAP tween is stepped by the main thread and stalls with it, and one
// created at the end of a long render starts from the clock before it, so its first frame jumps ahead.

const SWEEP = 'cubic-bezier(0.76, 0, 0.24, 1)'; // GSAP's power3.inOut (a quartic in-out)
const FADE = 'cubic-bezier(0.5, 1, 0.89, 1)'; // power1.out

let playing: Animation[] = [];
/** Bumped by every cover: a reveal that finishes after a newer cover began leaves the sheet to it. */
let generation = 0;

function sheet(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.page-sheet');
}

function reduced(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Stop the sheet's animations: it falls back to its stylesheet state (hidden, the panel above the screen). */
function stop(): void {
  playing.forEach((a) => a.cancel());
  playing = [];
}

function play(target: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions): Promise<void> {
  const a = target.animate(keyframes, { fill: 'both', ...options });
  playing.push(a);
  // A cancelled animation's promise rejects; the page change that waited for it has been overtaken anyway.
  return a.finished.then(
    () => undefined,
    () => undefined,
  );
}

export function coverPage(kind: 'sweep' | 'fade'): Promise<void> {
  const el = sheet();
  if (!el || reduced()) return Promise.resolve();
  const panel = el.querySelector<HTMLElement>('.page-sheet__panel');
  stop();
  generation++;
  el.style.visibility = 'visible';
  if (kind === 'fade' || !panel) {
    if (panel) void play(panel, [{ transform: 'translateY(0)' }, { transform: 'translateY(0)' }], { duration: 0 });
    return play(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: FADE });
  }
  return play(panel, [{ transform: 'translateY(-100%)' }, { transform: 'translateY(0)' }], { duration: 340, easing: SWEEP });
}

export function revealPage(kind: 'sweep' | 'fade'): void {
  const el = sheet();
  if (!el || reduced()) return;
  const panel = el.querySelector<HTMLElement>('.page-sheet__panel');
  const mine = generation;
  const finished =
    kind === 'fade' || !panel
      ? play(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: FADE })
      : play(panel, [{ transform: 'translateY(0)' }, { transform: 'translateY(100%)' }], { duration: 420, delay: 40, easing: SWEEP });
  void finished.then(() => {
    if (mine !== generation) return;
    el.style.visibility = '';
    stop();
  });
}
