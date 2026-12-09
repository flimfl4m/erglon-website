// Every route in every language loads with no console errors or warnings, and every
// template fits the screen on a phone.
import { test, expect } from '@playwright/test';
import { LANGS, TEMPLATES, EN_ONLY_TEMPLATES, at, langOf, watch, ready, sitemapPaths, scrollThrough, overflow, noProblems } from './helpers';

test('@desktop every page in the sitemaps, and every 404 page: no problem from top to bottom', async ({ page }) => {
  test.setTimeout(45 * 60_000);
  const problems = await watch(page);
  const paths = [...sitemapPaths(), ...LANGS.map((l) => at('/404/', l))];
  // With the seed: 29 products and the catalogue in seven languages (210), the other pages and the posts (67), and
  // the seven 404 pages. A sitemap that failed to parse would give a handful.
  expect(paths.length, 'the sitemaps list the site').toBeGreaterThan(250);
  for (const path of paths) {
    const r = await page.goto(path);
    expect(r?.status(), path).toBe(200);
    await ready(page);
    expect(new URL(page.url()).pathname, `${path} stays where it is`).toBe(path);
    expect(await page.getAttribute('html', 'lang'), `${path}: <html lang>`).toBe(langOf(path));
    await expect(page.locator('main h1').first(), `${path}: a visible heading`).toBeVisible();
    await scrollThrough(page);
  }
  noProblems(problems);
});

for (const lang of ['en', 'de', 'bg'] as const) {
  test(`@smoke every template in ${lang}: no problem, nothing wider than the screen`, async ({ page }) => {
    const problems = await watch(page);
    const paths = [...TEMPLATES.map((t) => at(t, lang)), ...(lang === 'en' ? EN_ONLY_TEMPLATES : [])];
    for (const path of paths) {
      await page.goto(path);
      await ready(page);
      await expect(page.locator('main h1').first(), path).toBeVisible();
      expect(await overflow(page), `${path} is wider than the screen`).toBeLessThanOrEqual(0);
      await scrollThrough(page);
      expect(await overflow(page), `${path} is wider than the screen after scrolling`).toBeLessThanOrEqual(0);
    }
    noProblems(problems);
  });
}
