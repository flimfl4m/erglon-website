// Per-page reveals, driven by data attributes so PHP-published markup can use them too:
//   data-reveal            rise and fade in (only things below the fold; the first screen never waits for JS)
//   data-split             masked line rise for headings (SplitText)
//   data-scramble          telemetry text resolves once (ScrambleText); screen readers get the final text
//   .lock[data-lock]       brackets lock on when the element comes into view
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { MQ } from './boot';
import { initMoments } from './moments';
import { measureSkippedSections } from './measure';
import { refreshSoon } from './scroll';

gsap.registerPlugin(ScrollTrigger);

function belowFold(el: Element): boolean {
  return el.getBoundingClientRect().top > window.innerHeight * 0.92;
}

export function initPageMotion(root: HTMLElement): () => void {
  measureSkippedSections();
  const mm = gsap.matchMedia(root);
  const reduced = matchMedia(MQ.reduced).matches;

  // Brackets lock on when seen (works with reduced motion too: it is a state change, not travel).
  const io = new IntersectionObserver(
    (entries) => {
      for (const en of entries) {
        if (en.isIntersecting) {
          en.target.classList.add('is-locked');
          io.unobserve(en.target);
        }
      }
    },
    { rootMargin: '0px 0px -12% 0px' },
  );
  // Feeds that "tune in" (moments.ts) lock as each one settles, so with motion on they are left to it.
  root.querySelectorAll('[data-lock]').forEach((el) => {
    if (!reduced && el.closest('[data-tune]')) return;
    io.observe(el);
  });

  mm.add(MQ.motion, () => {
    const items = gsap.utils.toArray<HTMLElement>('[data-reveal]', root).filter(belowFold);
    // GSAP warns about an empty target list, and some pages have nothing below the fold.
    if (items.length) {
      gsap.set(items, { opacity: 0, y: 22 });
      ScrollTrigger.batch(items, {
        start: 'top 90%',
        once: true,
        onEnter: (batch) => gsap.to(batch, { opacity: 1, y: 0, duration: 0.9, ease: 'expo.out', stagger: 0.08, overwrite: true, clearProps: 'transform' }),
      });
    }

    let splits: { revert: () => void }[] = [];
    let alive = true;
    const heads = gsap.utils.toArray<HTMLElement>('[data-split]', root).filter(belowFold);
    let near: IntersectionObserver | null = null;
    if (heads.length) {
      gsap.set(heads, { opacity: 0 });
      // SplitText loads when the first of these headings is about to come into view, not with the page.
      // Splitting keeps each heading's height (the masks' padding is cancelled by a negative margin), so the page
      // needs no refresh, which would stop a touch scroll in flight (7.6).
      const split = () => {
        near?.disconnect();
        near = null;
        void import('gsap/SplitText')
          .then(({ SplitText }) => {
            if (!alive) return;
            gsap.registerPlugin(SplitText);
            heads.forEach((h) => {
              // 'auto' names the element with its text (aria-label) and hides the pieces: right for headings, but a
              // paragraph may not carry a name, so screen readers could drop the text. Lines alone read fine as they
              // are, so a paragraph (a quote) keeps its text exposed.
              const heading = /^H[1-6]$/.test(h.tagName);
              const st = SplitText.create(h, { type: 'lines', mask: 'lines', linesClass: 'split-line-inner', aria: heading ? 'auto' : 'none' });
              splits.push(st);
              gsap.set(h, { opacity: 1 });
              gsap.from(st.lines, {
                yPercent: 125,
                duration: 1.1,
                ease: 'expo.out',
                stagger: 0.09,
                scrollTrigger: { trigger: h, start: 'top 88%', once: true },
              });
            });
          })
          .catch(() => {
            if (alive) gsap.set(heads, { opacity: 1 });
          });
      };
      near = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && split(), { rootMargin: '0px 0px 15% 0px' });
      heads.forEach((h) => near!.observe(h));
    }

    const tele = gsap.utils.toArray<HTMLElement>('[data-scramble]', root);
    if (tele.length) {
      void import('gsap/ScrambleTextPlugin').then(({ ScrambleTextPlugin }) => {
        if (!alive) return;
        gsap.registerPlugin(ScrambleTextPlugin);
        tele.forEach((el) => {
          const text = el.textContent ?? '';
          gsap.to(el, {
            duration: 1.1,
            scrambleText: { text, chars: '0123456789<>/·', speed: 0.6, revealDelay: 0.25 },
            scrollTrigger: { trigger: el, start: 'top 92%', once: true },
          });
        });
      });
    }

    return () => {
      alive = false;
      near?.disconnect();
      splits.forEach((s) => s.revert());
      splits = [];
    };
  });

  if (reduced) root.querySelectorAll('[data-lock]').forEach((el) => el.classList.add('is-locked'));

  const moments = initMoments(root);
  // One refresh once this page's triggers exist (debounced with the others: fonts, the core stage arming).
  refreshSoon(60);
  return () => {
    io.disconnect();
    moments();
    mm.revert();
  };
}
