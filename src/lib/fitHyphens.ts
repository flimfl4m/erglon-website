import { useEffect } from 'react';

// Hyphenation in headings and table cells, only where it is needed.
// `hyphens: auto` also splits words that would fit on a line of their own ("Intelligente Bild-gebung" in a hero), so
// headings and cells are `hyphens: manual` and get `data-hyphens`, which turns hyphenation on (base.css), only when one
// of their words is wider than the element itself: long German, Ukrainian or Bulgarian words in display type on a
// phone, "Medienprozessoren" in a desktop hero column, "Bildwiederholfrequenz" in a phone's specification table.
// In such an element, only words at least as long as the shortest one that doesn't fit may be hyphenated
// (hyphenate-limit-chars), so "Procesadores multimedia" doesn't become "multi-media" too. Headings never widen their
// column on account of a long word (overflow-wrap: anywhere, base.css): without JavaScript, the word wraps unhyphenated.

// Words as the browser may break them: at ordinary spaces and after a hyphen. No-break spaces stay inside a word.
const WORDS = /[^ \t\n\r\f\-\u2010]+[-\u2010]?/g;

export function fitHyphens(root: ParentNode = document): void {
  const heads = [...root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, th, td')].filter((h) => h.getClientRects().length > 0);
  if (!heads.length) return;
  // Write every probe first, then read them all: one layout for the whole page.
  const probes = heads.map((h) => {
    const probe = document.createElement('span');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;white-space:nowrap;pointer-events:none';
    for (const word of new Set(h.textContent?.match(WORDS) ?? [])) {
      const s = document.createElement('span');
      s.textContent = word.replace(/[-\u2010]$/, '');
      probe.append(s);
    }
    h.append(probe);
    return probe;
  });
  // The shortest word (in letters) that doesn't fit, or 0. Within a pixel of the width counts as not fitting: the
  // browser's own line breaking rounds differently.
  const needs = heads.map((h, i) => {
    const cs = getComputedStyle(h);
    const room = h.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const long = [...probes[i].children].filter((s) => s.getBoundingClientRect().width > room - 1).map((s) => [...(s.textContent ?? '')].length);
    return long.length ? Math.min(...long) : 0;
  });
  probes.forEach((p) => p.remove());
  heads.forEach((h, i) => {
    if (needs[i]) {
      h.dataset.hyphens = '';
      h.style.setProperty('hyphenate-limit-chars', `${needs[i]} 3 3`);
    } else if (h.dataset.hyphens !== undefined) {
      delete h.dataset.hyphens;
      h.style.removeProperty('hyphenate-limit-chars');
    }
  });
}

/** Fits the headings after each page change, once the fonts have loaded, and when the width changes. */
export function useFitHyphens(pageKey: number): void {
  useEffect(() => {
    fitHyphens();
    let alive = true;
    void document.fonts?.ready.then(() => alive && fitHyphens());
    return () => {
      alive = false;
    };
  }, [pageKey]);

  useEffect(() => {
    let width = window.innerWidth;
    let frame = 0;
    const onResize = () => {
      if (window.innerWidth === width) return; // a phone's address bar changes the height only
      width = window.innerWidth;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fitHyphens());
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      cancelAnimationFrame(frame);
    };
  }, []);
}
