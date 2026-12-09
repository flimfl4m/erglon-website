// Shared by the end-to-end specs: what counts as a problem on a page, waiting for the app, the site's addresses.
import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIST } from '../api/lib.mjs';

export { DIST };
export const BASE = `http://127.0.0.1:${Number(process.env.PORT || 4530)}`;
export const LANGS = ['en', 'fr', 'de', 'uk', 'it', 'es', 'bg'] as const;
export type Lang = (typeof LANGS)[number];

/** '/about-us/' in a language: '/de/about-us/' */
export const at = (rest: string, lang: string): string => (lang === 'en' ? rest : `/${lang}${rest}`);
/** The language of a site path. */
export const langOf = (path: string): Lang => {
  const first = path.split('/')[1] as Lang;
  return (LANGS as readonly string[]).includes(first) ? first : 'en';
};

/** The templates, by a representative address (English path; see `at`). Posts and the CEO page are English only. */
export const TEMPLATES = [
  '/',
  '/about-us/',
  '/products/',
  '/product/truvision-640-pro/',
  '/oled-displays/',
  '/next-level-media-processors/',
  '/news/',
  '/contact-us/',
  '/terms-and-conditions/',
  '/privacy-policy/',
  '/404/',
] as const;
/** The CEO card, a Bulgarian notice, and the long English article (images, text diagrams that scroll sideways). */
export const EN_ONLY_TEMPLATES = [
  '/george-stantchev/',
  '/covid-19/',
  '/the-evolution-of-compact-thermal-cores-and-ai-enhanced-multi-spectrum-vision-for-tactical-dominance/',
] as const;

/**
 * Collects what counts as a problem: console errors and warnings (CSP violations among them),
 * uncaught errors, and this site's requests that fail or answer 400 or more. Await it before the first goto.
 */
export async function watch(page: Page, opts: { ignore?: RegExp[] } = {}): Promise<string[]> {
  const problems: string[] = [];
  // The browser's own notes, not faults of the site: Firefox's advice about effects tied to scrolling (it prints it
  // for any page that moves things as it scrolls), and its report that this headless machine has no WebGL (the home
  // page then keeps the core's still tier, as designed; core.spec.ts checks the full tier in Chromium).
  const browserNotes = [/scroll-linked positioning effect/, /Failed to create WebGL context/];
  const where = () => {
    try {
      return new URL(page.url()).pathname;
    } catch {
      return page.url();
    }
  };
  const keep = (s: string) => {
    if (![...browserNotes, ...(opts.ignore ?? [])].some((r) => r.test(s))) problems.push(s);
  };
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`));
  });
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') keep(`${m.type()}: ${m.text()} [${where()}]`);
  });
  page.on('pageerror', (e) => keep(`uncaught: ${e.message} [${where()}]`));
  page.on('response', (r) => {
    if (r.url().startsWith(BASE) && r.status() >= 400) keep(`HTTP ${r.status()} ${r.url().slice(BASE.length)} [${where()}]`);
  });
  page.on('requestfailed', (r) => {
    const why = r.failure()?.errorText ?? '';
    // Leaving a page cancels what it was still loading: not a fault.
    if (r.url().startsWith(BASE) && !/ERR_ABORTED|NS_BINDING_ABORTED|cancelled/i.test(why)) keep(`failed ${r.url().slice(BASE.length)}: ${why} [${where()}]`);
  });
  return problems;
}

/** The app is live: hydrated (or rendered) and its effects have run. */
export async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => document.documentElement.dataset.app === 'live');
}

/** Every address in the two sitemaps, as site paths. */
export function sitemapPaths(): string[] {
  const out: string[] = [];
  for (const f of ['sitemap-pages.xml', 'sitemap-products.xml']) {
    const xml = readFileSync(join(DIST, f), 'utf8');
    for (const m of xml.matchAll(/<loc>https:\/\/erglon\.com(\/[^<]*)<\/loc>/g)) out.push(m[1]);
  }
  return [...new Set(out)];
}

/** Scroll to the bottom in screen-sized steps, so that everything tied to scrolling runs, then back to the top. */
export async function scrollThrough(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const step = Math.max(240, Math.round(innerHeight * 0.9));
    for (let y = step; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await pause(30);
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
    await pause(150);
    window.scrollTo(0, 0);
    await pause(30);
  });
}

/**
 * How far the page is wider than the screen. On a phone Chrome widens the layout viewport to fit content that sticks
 * out (even where the body clips it), and `clientWidth` grows with it, so this compares against the screen's width.
 */
export async function overflow(page: Page): Promise<number> {
  const screen = page.viewportSize()?.width ?? 0;
  return page.evaluate((w) => Math.max(document.documentElement.scrollWidth, window.innerWidth, document.documentElement.clientWidth) - w, screen);
}

/**
 * Wait until what moves by itself has finished: reveals started by scrolling, CSS transitions and finite animations,
 * and the home page's line that lights its claims in turn. Axe judges the page at rest, as a visitor reads it.
 */
export async function settle(page: Page): Promise<void> {
  // Sections below the fold use content-visibility: auto, and off screen their transitions don't run. The site's own
  // switch (html.cv-measure, motion/measure.ts) renders them for real, so they reach the state a visitor sees.
  await page.evaluate(() => document.documentElement.classList.add('cv-measure'));
  await page.waitForTimeout(700); // scroll-started reveals (GSAP tweens, not visible to getAnimations)
  await page.waitForFunction(
    () => {
      const unlit = document.querySelectorAll('[data-why-line][data-armed] > li:not(.is-lit)').length;
      const running = document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity).length;
      return unlit === 0 && running === 0;
    },
    null,
    { timeout: 10_000 },
  );
}

/** Forms refuse a post made sooner than 3 s after they appeared (a bot's speed): wait that long. */
export async function humanPause(page: Page): Promise<void> {
  await page.waitForTimeout(3200);
}

export function noProblems(problems: string[], what = 'no console errors or warnings, no failed requests'): void {
  expect(problems, what).toEqual([]);
}
