// Sections below the fold use `content-visibility: auto`. Until the browser has laid one out, its
// height is a placeholder, so trigger positions measured then are wrong for everything after it, and reveals fire
// late or never. While ScrollTrigger measures (every refresh: load, fonts, resize), lay those sections out for real,
// and keep them so for two frames: long enough for the browser to record their real size
// (`contain-intrinsic-block-size: auto …`), which it then keeps while it skips them again.
import { ScrollTrigger } from 'gsap/ScrollTrigger';

let installed = false;

export function measureSkippedSections(): void {
  if (installed) return;
  installed = true;
  const html = document.documentElement;
  let raf = 0;
  ScrollTrigger.addEventListener('refreshInit', () => {
    cancelAnimationFrame(raf);
    html.classList.add('cv-measure');
  });
  ScrollTrigger.addEventListener('refresh', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => html.classList.remove('cv-measure'));
    });
  });
}
