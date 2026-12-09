// Accessibility: axe on every template in en, de and bg with zero violations, open states included
// (menu, dialog, language list, a form showing its errors); on a phone, every touch target at least 44 px.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { TEMPLATES, EN_ONLY_TEMPLATES, at, ready, scrollThrough, settle } from './helpers';

async function axe(page: Page, what: string, include?: string): Promise<void> {
  let b = new AxeBuilder({ page });
  if (include) b = b.include(include);
  const r = await b.analyze();
  const found = r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 4).map((n) => n.target.join(' ')).join(' | ')}`);
  expect(found, `axe on ${what}`).toEqual([]);
}

for (const lang of ['en', 'de', 'bg'] as const) {
  test(`axe: every template in ${lang}`, async ({ page }) => {
    test.setTimeout(5 * 60_000);
    const paths = [...TEMPLATES.map((t) => at(t, lang)), ...(lang === 'en' ? EN_ONLY_TEMPLATES : [])];
    for (const path of paths) {
      await page.goto(path);
      await ready(page);
      // Everything revealed by scrolling is in its final state before it is judged.
      await scrollThrough(page);
      await settle(page);
      await axe(page, path);
    }
  });
}

test('axe: open states (language list or menu, a dialog, a form with errors)', async ({ page, isMobile }) => {
  await page.goto('/about-us/');
  await ready(page);
  if (isMobile) {
    await page.locator('.site-header .menu-btn').click();
    await expect(page.locator('#mobile-menu')).toBeVisible();
    await axe(page, 'the open menu');
    await page.keyboard.press('Escape');
  } else {
    await page.locator('.lang__btn').click();
    await expect(page.locator('.lang__list')).toBeVisible();
    await axe(page, 'the open language list');
    await page.keyboard.press('Escape');
    await page.locator('.site-header .header-cta').click();
    await expect(page.locator('dialog.dialog[open]')).toBeVisible();
    await axe(page, 'the support dialog', 'dialog.dialog[open]');
    await page.keyboard.press('Escape');
  }
  await page.goto('/contact-us/');
  await ready(page);
  await page.locator('#contact-consent').locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await expect(page.locator('#contact-name')).toHaveAttribute('aria-invalid', 'true');
  await axe(page, 'the contact form showing its errors');
});

/** Interactive elements under 44 × 44 px, other than links inside running text (WCAG's "inline" exception). */
async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const hidden = (el: Element) => {
      if (el.closest('[hidden], [aria-hidden="true"], .sr-only, .form__hp, dialog:not([open]), noscript')) return true;
      for (let p: Element | null = el; p && p !== document.body; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return true;
      }
      return false;
    };
    const inline = (el: Element) => {
      if (el.tagName !== 'A') return false;
      const block = el.closest('p, li, dd, td, figcaption, blockquote, .pub-prose, address');
      if (!block) return false;
      const own = (el.textContent ?? '').trim().length;
      return (block.textContent ?? '').trim().length > own + 3;
    };
    // What a tap can land on: the element, and an absolutely placed ::before or ::after (an invisible margin around
    // a link, or a card's stretched link). Their insets count from the nearest positioned box's padding box.
    const target = (el: HTMLElement): DOMRect => {
      const r = el.getBoundingClientRect();
      let [left, top, right, bottom] = [r.left, r.top, r.right, r.bottom];
      for (const which of ['::before', '::after']) {
        const p = getComputedStyle(el, which);
        if (p.content === 'none' || p.content === 'normal' || p.position !== 'absolute' || p.display === 'none' || p.pointerEvents === 'none') continue;
        let cb: HTMLElement | null = el;
        while (cb && cb !== document.body && getComputedStyle(cb).position === 'static') cb = cb.parentElement;
        if (!cb) continue;
        const c = cb.getBoundingClientRect();
        const cs = getComputedStyle(cb);
        const ox = c.left + parseFloat(cs.borderLeftWidth);
        const oy = c.top + parseFloat(cs.borderTopWidth);
        const [t, l, w, h] = [p.top, p.left, p.width, p.height].map(parseFloat);
        if ([t, l, w, h].some(Number.isNaN)) continue;
        left = Math.min(left, ox + l);
        top = Math.min(top, oy + t);
        right = Math.max(right, ox + l + w);
        bottom = Math.max(bottom, oy + t + h);
      }
      return new DOMRect(left, top, right - left, bottom - top);
    };
    for (const el of document.querySelectorAll<HTMLElement>('a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button]')) {
      if (hidden(el) || inline(el)) continue;
      let r = target(el);
      if (r.width < 2 || r.height < 2) continue; // screen-reader only (the skip link until focused)
      // A checkbox's target is its whole label.
      const label = (el as HTMLInputElement).labels?.[0];
      if (label && /checkbox|radio/.test((el as HTMLInputElement).type)) r = label.getBoundingClientRect();
      if (r.width < 43.5 || r.height < 43.5) {
        const text = (el.textContent || el.getAttribute('aria-label') || (el as HTMLInputElement).name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
        out.push(`${el.tagName.toLowerCase()}.${(el.className || '').toString().split(' ')[0]} "${text}" ${Math.round(r.width)}×${Math.round(r.height)}`);
      }
    }
    return [...new Set(out)];
  });
}

test('touch targets are at least 44 px on a phone', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch sizes are for touch screens');
  const found: string[] = [];
  for (const path of [...TEMPLATES, ...EN_ONLY_TEMPLATES]) {
    await page.goto(path);
    await ready(page);
    await scrollThrough(page);
    for (const s of await smallTargets(page)) found.push(`${path}: ${s}`);
  }
  await page.locator('.site-header .menu-btn').click();
  for (const s of await smallTargets(page)) found.push(`menu: ${s}`);
  expect(found).toEqual([]);
});
