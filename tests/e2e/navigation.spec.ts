// Moving around the site: the language switcher keeps the page; the guard sends unknown
// addresses to /404/ and old ones to their new home; a product address with no file renders in fallback mode; the
// router moves between pages without reloading; the page-change sheet; the language suggestion.
import { test, expect, type Page } from '@playwright/test';
import { existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { DIST, watch, ready, noProblems } from './helpers';

/** Pick a language from the header's list, or from the menu where the header has no room for it. */
async function chooseLanguage(page: Page, lang: string): Promise<void> {
  const btn = page.locator('.site-header .lang__btn');
  if (await btn.isVisible()) {
    await btn.click();
    await page.locator(`.lang__list a[hreflang="${lang}"]`).click();
  } else {
    await page.locator('.site-header .menu-btn').click();
    await page.locator(`#mobile-menu .mmenu__langs a[hreflang="${lang}"]`).click();
  }
}

test('@smoke the language switcher keeps the page, and remembers the choice', async ({ page }) => {
  const problems = await watch(page);
  await page.goto('/about-us/');
  await ready(page);
  await chooseLanguage(page, 'de');
  await expect(page).toHaveURL(/\/de\/about-us\/$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.locator('main h1')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('erglon.lang'))).toBe('de');

  // A published product page, into a language whose script differs.
  await page.goto('/product/truvision-640-pro/');
  await ready(page);
  const name = await page.locator('main h1').textContent();
  await chooseLanguage(page, 'uk');
  await expect(page).toHaveURL(/\/uk\/product\/truvision-640-pro\/$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'uk');
  await expect(page.locator('main h1')).toHaveText(name ?? '');

  // A page that exists in English only (the CEO's card; posts have a page in every language): the other language's
  // home.
  await page.goto('/george-stantchev/');
  await ready(page);
  await chooseLanguage(page, 'fr');
  await expect(page).toHaveURL(/\/fr\/$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  noProblems(problems);
});

test('the guard: unknown addresses reach /404/ in their language; old addresses reach their new home', async ({ page }) => {
  // One slug-shaped name may be a post: the app asks post.php, and its 404 answer sends the visitor on to /404/. Any
  // other failed request still shows up as its own HTTP line.
  const problems = await watch(page, { ignore: [/^HTTP 404 \/api\/post\.php\?slug=(no-such-page|product-of-the-past)&lang=(en|bg) /, /status of 404/] });
  for (const [from, to] of [
    ['/no-such-page/', '/404/'],
    ['/de/no-such/deep/address/', '/de/404/'],
    ['/bg/product-of-the-past', '/bg/404/'],
    ['/shop/', '/products/'],
    ['/my-account/', '/contact-us/'],
    ['/тхруежисион-поситионс/', '/bg/thruvision-positions/'],
    ['/spectral-range/lwir-8-µm-14-µm/', '/product/truvision-320/'],
    ['/de/about-us', '/de/about-us/'],
  ]) {
    await page.goto(from);
    await expect(page, from).toHaveURL(new RegExp(`${to.replace(/[/.]/g, '\\$&')}$`));
    await ready(page);
    await expect(page.locator('main h1').first(), from).toBeVisible();
  }
  noProblems(problems);
});

test('a product address with no file renders the product from the API (fallback mode)', async ({ page }) => {
  // As if the publisher hadn't written this language's page yet.
  const file = join(DIST, 'fr/product/truvision-640-pro/index.html');
  const aside = `${file}.e2e-aside`;
  renameSync(file, aside);
  try {
    const problems = await watch(page);
    await page.goto('/fr/product/truvision-640-pro/');
    await ready(page);
    await expect(page).toHaveURL(/\/fr\/product\/truvision-640-pro\/$/);
    await expect(page.locator('main h1')).toHaveText(/TruVision 640 PRO/i);
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page.locator('html')).not.toHaveClass(/is-fallback/);
    // The head is this page's, not the home page's whose HTML it received.
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', 'https://erglon.com/fr/product/truvision-640-pro/');
    await expect(page).toHaveTitle(/TruVision 640 PRO/i);
    await expect(page.locator('#quote form')).toBeVisible();
    noProblems(problems);
  } finally {
    if (existsSync(aside)) renameSync(aside, file);
  }

  // A product that doesn't exist: the 404 page, in the address's language.
  await page.goto('/fr/product/no-such-product/');
  await expect(page).toHaveURL(/\/fr\/404\/$/);
});

test('@desktop the router moves between pages without reloading, and Back returns', async ({ page }) => {
  const problems = await watch(page);
  await page.goto('/');
  await ready(page);
  await page.evaluate(() => ((window as unknown as { __sameDocument: boolean }).__sameDocument = true));
  await page.locator('.site-nav').getByRole('link', { name: 'About Us' }).click();
  await expect(page).toHaveURL(/\/about-us\/$/);
  await expect(page).toHaveTitle(/About/);
  await expect(page.locator('main h1')).toBeFocused();
  await page.locator('.site-nav').getByRole('link', { name: 'Products', exact: true }).click();
  await expect(page).toHaveURL(/\/products\/$/);
  await expect(page.locator('.pub-card').first()).toBeVisible();
  await page.locator('.pub-card a').first().click();
  await expect(page).toHaveURL(/\/product\/[a-z0-9-]+\/$/);
  await expect(page.locator('#quote form')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/products\/$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/about-us\/$/);
  expect(await page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument), 'no reload on the way').toBe(true);
  noProblems(problems);
});

type SheetFrame = { path: string; on: boolean; opacity: number; top: number };

/**
 * Records the page-change sheet every frame from now on, for four seconds: the page shown, whether the sheet shows,
 * its opacity, and the top of its panel as a share of the screen (0: the panel covers the screen, 1: it is below it).
 * Also once more as the router hands the old page over (history.pushState). It does that in the frame in which the
 * cover ends, before that frame's callbacks run, so the frames alone never show the old page fully covered. A browser
 * that skips frames while the old page is still busy (Firefox, just after load) can then leave none in the cover's
 * last 56 ms, the only part where the panel is within 2% of the top.
 */
async function recordSheet(page: Page): Promise<() => Promise<SheetFrame[]>> {
  await page.evaluate(() => {
    const sheet = document.querySelector<HTMLElement>('.page-sheet')!;
    const panel = sheet.querySelector<HTMLElement>('.page-sheet__panel')!;
    const frames: { path: string; on: boolean; opacity: number; top: number }[] = [];
    (window as unknown as { __sheet: typeof frames }).__sheet = frames;
    const sample = () => {
      const cs = getComputedStyle(sheet);
      frames.push({ path: location.pathname, on: cs.visibility === 'visible', opacity: Number(cs.opacity), top: panel.getBoundingClientRect().top / innerHeight });
    };
    const pushState = history.pushState;
    history.pushState = (...args) => {
      sample();
      pushState.apply(history, args);
    };
    const t0 = performance.now();
    const tick = () => {
      sample();
      if (performance.now() - t0 < 4000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return () => page.evaluate(() => (window as unknown as { __sheet: SheetFrame[] }).__sheet);
}

const follow = (page: Page, href: string) => page.evaluate((h) => document.querySelector<HTMLAnchorElement>(`a[href="${h}"]`)!.click(), href);

test('@smoke a page change: the sheet covers the page, the new one swaps in under it, then the sheet slides down and away; Back fades', async ({ page }) => {
  const problems = await watch(page);
  await page.goto('/about-us/');
  await ready(page);
  const sheet = page.locator('.page-sheet');

  let frames = await recordSheet(page);
  await follow(page, '/products/');
  await expect(page).toHaveURL(/\/products\/$/);
  await expect(sheet).toBeHidden();
  const shown = (await frames()).filter((f) => f.on);
  const old = shown.filter((f) => f.path === '/about-us/');
  const next = shown.filter((f) => f.path === '/products/');
  expect(Math.min(...old.map((f) => Math.abs(f.top))), 'the sheet covered the old page').toBeLessThan(0.02);
  expect(Math.abs(next[0].top), 'the new page swapped in under the covering sheet').toBeLessThan(0.02);
  const tops = next.map((f) => Number(f.top.toFixed(3)));
  expect(tops.every((t, i) => t >= -0.02 && (i === 0 || t >= tops[i - 1])), `then the panel only moves down: ${tops.join(' ')}`).toBe(true);
  expect(tops.at(-1)!, 'and leaves the screen before the sheet hides').toBeGreaterThan(0.9);

  frames = await recordSheet(page);
  await page.goBack();
  await expect(page).toHaveURL(/\/about-us\/$/);
  await expect(sheet).toBeHidden();
  const back = (await frames()).filter((f) => f.on);
  expect(Math.max(...back.map((f) => f.opacity)), 'Back fades the sheet in').toBeGreaterThan(0.9);
  expect(Math.max(...back.map((f) => Math.abs(f.top))), 'with the panel over the screen, not beside it').toBeLessThan(0.01);
  noProblems(problems);
});

test.describe('under reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('a page change shows no sheet', async ({ page }) => {
    await page.goto('/about-us/');
    await ready(page);
    const frames = await recordSheet(page);
    await follow(page, '/products/');
    await expect(page).toHaveURL(/\/products\/$/);
    await expect(page.locator('main h1')).toBeFocused();
    expect((await frames()).filter((f) => f.on)).toEqual([]);
  });
});

test.describe('a visitor whose browser prefers German', () => {
  test.use({ locale: 'de-DE' });

  test('is offered German once, and can take it or decline it', async ({ page }) => {
    const problems = await watch(page);
    await page.goto('/about-us/');
    await ready(page);
    const bar = page.locator('.suggest');
    await expect(bar).toBeVisible();
    await expect(bar.locator('a[hreflang="de"]')).toHaveAttribute('href', '/de/about-us/');
    await bar.getByRole('button').click();
    await expect(bar).toHaveCount(0);
    await page.goto('/contact-us/');
    await ready(page);
    await expect(page.locator('.suggest')).toHaveCount(0);

    // A new visit: take the offer.
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.goto('/about-us/');
    await ready(page);
    await page.locator('.suggest a[hreflang="de"]').click();
    await expect(page).toHaveURL(/\/de\/about-us\/$/);
    expect(await page.evaluate(() => localStorage.getItem('erglon.lang'))).toBe('de');
    await expect(page.locator('.suggest')).toHaveCount(0);
    noProblems(problems);
  });
});
