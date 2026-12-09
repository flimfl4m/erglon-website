// Keyboard only: the skip link, the header and its products menu, the phone menu, a product
// page and its form, with a visible focus indicator on everything that takes focus.
import { test, expect, type Page } from '@playwright/test';
import { clearRateLimits, mailCount, resetMail } from '../api/lib.mjs';
import { watch, ready, humanPause, noProblems } from './helpers';

/** What the focused element looks like when focused: an outline or a ring, on itself, on its ::after or ::before
 *  (stretched card links draw it there, around the card), or on its label. */
async function focusShows(page: Page): Promise<{ what: string; visible: boolean }> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return { what: 'body', visible: false };
    const drawn = (cs: CSSStyleDeclaration) => (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none';
    const ring = drawn(getComputedStyle(el)) || drawn(getComputedStyle(el, '::after')) || drawn(getComputedStyle(el, '::before'));
    const shadow = false;
    const label = el.closest('label');
    const labelRing = !!label && getComputedStyle(label).outlineStyle !== 'none';
    const what = `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}"`;
    return { what, visible: ring || shadow || labelRing };
  });
}

/** Tab until `target` has the focus, checking that each stop shows it. */
async function tabTo(page: Page, target: (p: Page) => Promise<boolean>, max = 60): Promise<void> {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    const f = await focusShows(page);
    expect(f.visible, `focus is visible on ${f.what}`).toBe(true);
    if (await target(page)) return;
  }
  throw new Error('the target was never reached by Tab');
}
const focused = (sel: string) => (p: Page) => p.evaluate((s) => !!document.activeElement?.matches(s), sel);

test('@desktop the skip link, the header, the products menu and the language list, by keyboard', async ({ page }) => {
  const problems = await watch(page);
  await page.goto('/about-us/');
  await ready(page);

  await page.keyboard.press('Tab');
  const skip = page.locator('.skip-link');
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
  // From the main content, the next stop is inside it, not back in the header.
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('main'))).toBe(true);

  // The header, in order: every stop shows its focus; the products menu opens and closes by keyboard.
  await page.goto('/about-us/');
  await ready(page);
  await page.keyboard.press('Tab'); // the skip link
  const toggle = page.locator('.site-nav__toggle').first();
  await tabTo(page, focused('.site-nav__toggle'));
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('.site-nav__panel'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();

  // The language list.
  await tabTo(page, focused('.lang__btn'));
  await page.keyboard.press('Enter');
  await expect(page.locator('.lang__list')).toBeVisible();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('.lang__list'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('.lang__list')).toBeHidden();
  await expect(page.locator('.lang__btn')).toBeFocused();
  noProblems(problems);
});

test.describe('a narrow window', () => {
  test.use({ viewport: { width: 820, height: 900 } });

  test('@desktop the menu opens by keyboard, keeps focus inside, and Escape closes it', async ({ page }) => {
    const problems = await watch(page);
    await page.goto('/');
    await ready(page);
    const btn = page.locator('.site-header .menu-btn');
    await tabTo(page, focused('.site-header .menu-btn'));
    await page.keyboard.press('Enter');
    const menu = page.locator('#mobile-menu');
    await expect(menu).toBeVisible();
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    expect(await page.evaluate(() => !!document.activeElement?.closest('#mobile-menu'))).toBe(true);
    // Tab past the last item comes back to the first: focus never leaves the menu.
    const stops = await menu.locator('a[href], button:not([disabled])').count();
    for (let i = 0; i < stops + 2; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('#mobile-menu')), `stop ${i}`).toBe(true);
      const f = await focusShows(page);
      expect(f.visible, `focus is visible on ${f.what}`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(btn).toBeFocused();
    noProblems(problems);
  });
});

test('@desktop a product page by keyboard: to the quote form, filled and sent', async ({ page }) => {
  clearRateLimits();
  resetMail();
  const problems = await watch(page);
  await page.goto('/product/truvision-640-pro/');
  await ready(page);
  await page.keyboard.press('Tab'); // the skip link
  await tabTo(page, focused('.product-hero__actions a[href="#quote"]'));
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#quote$/);
  // The link moved the focus to the form's section: the next stop is the form's first field.
  await page.keyboard.press('Tab');
  await expect(page.locator('#quote-name')).toBeFocused();
  await page.keyboard.type('Ana Test');
  await page.keyboard.press('Tab');
  await page.keyboard.type('ana.test@example.com');
  await page.keyboard.press('Tab'); // phone (optional)
  await page.keyboard.press('Tab'); // company (optional)
  await page.keyboard.press('Tab');
  await expect(page.locator('#quote-message')).toBeFocused();
  await page.keyboard.type('Forty cores for a test rig, please.');
  await page.keyboard.press('Tab');
  await expect(page.locator('#quote-consent')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.locator('#quote-consent')).toBeChecked();
  await page.keyboard.press('Tab');
  const f = await focusShows(page);
  expect(f.visible, `focus is visible on ${f.what}`).toBe(true);
  await humanPause(page);
  const before = mailCount();
  await page.keyboard.press('Enter');
  await expect(page.locator('#quote .form__success h3')).toBeFocused();
  await expect.poll(() => mailCount()).toBe(before + 1);
  noProblems(problems);
});
