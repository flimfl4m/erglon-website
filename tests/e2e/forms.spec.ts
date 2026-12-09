// Every form's happy path and error paths. Happy paths go through the real API and the
// captured mail (qa/mail); server failures are simulated, since the real server only fails when something is wrong.
import { test, expect, type Page } from '@playwright/test';
import { clearRateLimits, lastMail, mailCount, resetMail } from '../api/lib.mjs';
import { watch, ready, humanPause, noProblems } from './helpers';

const VISITOR = { name: 'Ana Test', email: 'ana.test@example.com', company: 'Test Optics', country: 'Bulgaria', phone: '+359 888 000 000' };
const MESSAGE = 'We need a thermal core for a test rig, about forty units.';

type Kind = 'inquiry' | 'contact' | 'quote' | 'support' | 'docs' | 'ceo';
/** The fields each form requires (EnquiryForm.tsx), filled the way a visitor would. */
const FILL: Record<Kind, string[]> = {
  inquiry: ['name', 'email', 'company', 'topic', 'message'],
  contact: ['name', 'email', 'phone', 'topic', 'message'],
  quote: ['name', 'email', 'company', 'message'],
  support: ['name', 'email', 'phone', 'message'],
  docs: ['name', 'email', 'company', 'country'],
  ceo: ['name', 'email', 'company', 'message'],
};

async function fill(page: Page, prefix: string, kind: Kind): Promise<void> {
  for (const name of FILL[kind]) {
    const el = page.locator(`#${prefix}-${name}`);
    if (name === 'topic') await el.selectOption({ index: 1 });
    else if (name === 'message') await el.fill(MESSAGE);
    else await el.fill(VISITOR[name as keyof typeof VISITOR]);
  }
  await page.locator(`#${prefix}-consent`).check();
}

/** Send a filled form and check what arrives: the thank-you, and one mail to the site's inbox from the visitor. */
async function sendAndCheck(page: Page, prefix: string): Promise<void> {
  const before = mailCount();
  await humanPause(page);
  await page.locator(`#${prefix}-consent`).locator('xpath=ancestor::form').getByRole('button', { name: /./ }).last().click();
  const done = page.locator('.form__success[role=status]');
  await expect(done).toBeVisible();
  await expect(done.locator('h3')).toContainText('Ana');
  await expect(done.locator('h3')).toBeFocused();
  await expect.poll(() => mailCount()).toBe(before + 1);
  const m = lastMail();
  expect(m.headers.to).toBe('test@example.com');
  expect(m.headers['reply-to']).toContain(VISITOR.email);
  expect(m.headers.subject).toMatch(/^\[Erglon\] /);
}

/** Submitting an empty form: nothing is sent, the first field says what's wrong and has the focus. */
async function emptySubmit(page: Page, prefix: string, first: string): Promise<void> {
  const before = mailCount();
  const form = page.locator(`#${prefix}-consent`).locator('xpath=ancestor::form');
  await form.getByRole('button', { name: /./ }).last().click();
  const field = page.locator(`#${prefix}-${first}`);
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toBeFocused();
  await expect(page.locator(`#${prefix}-${first}-err`)).toBeVisible();
  await expect(page.locator(`#${prefix}-consent`)).toHaveAttribute('aria-invalid', 'true');
  expect(mailCount()).toBe(before);
}

/** Open the engineering-support dialog the way the page offers it: the header's button, or on a phone the bar. */
async function openSupport(page: Page): Promise<void> {
  const cta = page.locator('.site-header .header-cta');
  if (await cta.isVisible()) await cta.click();
  else await page.locator('.action-bar .btn--primary').click();
  await expect(page.locator('dialog.dialog[open]')).toBeVisible();
}

test.beforeEach(() => {
  clearRateLimits();
  resetMail();
});

test('@smoke the contact form: error, then sent', async ({ page }) => {
  const problems = await watch(page);
  await page.goto('/contact-us/');
  await ready(page);
  await emptySubmit(page, 'contact', 'name');
  await fill(page, 'contact', 'contact');
  await expect(page.locator('#contact-name')).not.toHaveAttribute('aria-invalid', 'true');
  await sendAndCheck(page, 'contact');
  noProblems(problems);
});

test('the inquiry form on the home page: error, then sent', async ({ page }) => {
  const problems = await watch(page);
  await page.goto('/');
  await ready(page);
  await page.locator('#home-inquiry-name').scrollIntoViewIfNeeded();
  await emptySubmit(page, 'home-inquiry', 'name');
  await fill(page, 'home-inquiry', 'inquiry');
  await sendAndCheck(page, 'home-inquiry');
  noProblems(problems);
});

test('the quote form on a product page: error, then sent with the product', async ({ page }) => {
  const problems = await watch(page);
  await page.goto('/de/product/truvision-640-pro/');
  await ready(page);
  await page.locator('#quote-name').scrollIntoViewIfNeeded();
  await emptySubmit(page, 'quote', 'name');
  await fill(page, 'quote', 'quote');
  await sendAndCheck(page, 'quote');
  expect(lastMail().body).toContain('truvision-640-pro');
  noProblems(problems);
});

test('the engineering-support dialog: a wrong email is caught, then sent; Escape closes it', async ({ page }) => {
  const problems = await watch(page);
  await page.goto('/about-us/');
  await ready(page);
  await openSupport(page);
  const dlg = page.locator('dialog.dialog[open]');
  const prefix = (await dlg.locator('input[id$="-name"]').getAttribute('id'))!.replace(/-name$/, '');
  await expect(page.locator(`#${prefix}-name`)).toBeFocused();
  await fill(page, prefix, 'support');
  await page.locator(`#${prefix}-email`).fill('ana.test@example');
  await dlg.getByRole('button', { name: /./ }).last().click();
  await expect(page.locator(`#${prefix}-email`)).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator(`#${prefix}-email`)).toBeFocused();
  await page.locator(`#${prefix}-email`).fill(VISITOR.email);
  await sendAndCheck(page, prefix);
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  noProblems(problems);
});

test('a document request from a product page names the document', async ({ page }) => {
  const problems = await watch(page);
  await page.goto('/product/truvision-640-pro/');
  await ready(page);
  const ask = page.locator('[data-doc-request]').first();
  const title = (await ask.getAttribute('data-doc-title')) ?? '';
  await ask.scrollIntoViewIfNeeded();
  await ask.click();
  const dlg = page.locator('dialog.dialog[open]');
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText(title);
  const prefix = (await dlg.locator('input[id$="-name"]').getAttribute('id'))!.replace(/-name$/, '');
  await emptySubmit(page, prefix, 'name');
  await fill(page, prefix, 'docs');
  await sendAndCheck(page, prefix);
  expect(lastMail().body).toContain(title);
  noProblems(problems);
});

test('the CEO page form: error, then sent with the chosen interests', async ({ page }) => {
  const problems = await watch(page);
  await page.goto('/george-stantchev/');
  await ready(page);
  await page.locator('#ceo-name').scrollIntoViewIfNeeded();
  await emptySubmit(page, 'ceo', 'name');
  await fill(page, 'ceo', 'ceo');
  const interest = page.locator('input[id^="ceo-interests-"]').first();
  await interest.check();
  await sendAndCheck(page, 'ceo');
  noProblems(problems);
});

test('the newsletter: a wrong address is refused, then the sign-up is confirmed by mail', async ({ page }) => {
  const problems = await watch(page);
  await page.goto('/news/');
  await ready(page);
  const box = page.locator('.newsletter');
  await box.scrollIntoViewIfNeeded();
  const email = box.locator('input[type=email]');
  await email.fill('not-an-address');
  await box.locator('input[type=checkbox]').first().check();
  await humanPause(page);
  await box.getByRole('button').click();
  await expect(box.locator('[role=alert]')).toBeVisible();
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  const before = mailCount();
  await email.fill(`news.${Date.now()}@example.com`);
  await box.getByRole('button').click();
  await expect(box.locator('[role=status]')).toBeVisible();
  await expect.poll(() => mailCount()).toBe(before + 1);
  expect(lastMail().headers.to).toMatch(/^news\.\d+@example\.com$/);
  noProblems(problems);
});

test('when the server fails or refuses, the form says so and keeps what was typed', async ({ page }) => {
  // These answers are made up here, so the browser's own report of them is expected.
  const problems = await watch(page, { ignore: [/status of (422|429|500)/, /HTTP (422|429|500) \/api\/enquiry\.php/] });
  await page.goto('/contact-us/');
  await ready(page);
  await fill(page, 'contact', 'contact');
  const submit = page.locator('#contact-consent').locator('xpath=ancestor::form').getByRole('button', { name: /./ }).last();
  const answer = (status: number, body: object) =>
    page.route('**/api/enquiry.php', (r) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }), { times: 1 });

  await humanPause(page);
  await answer(500, { ok: false, error: 'server' });
  await submit.click();
  await expect(page.locator('#contact-alert[role=alert]')).toBeVisible();
  await expect(page.locator('#contact-name')).toHaveValue(VISITOR.name);

  await answer(429, { ok: false, error: 'rate_limited' });
  await submit.click();
  await expect(page.locator('#contact-alert[role=alert]')).toBeVisible();

  await answer(422, { ok: false, errors: { email: 'invalid_email' } });
  await submit.click();
  await expect(page.locator('#contact-email')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#contact-email')).toBeFocused();
  await expect(page.locator('#contact-email-err')).toBeVisible();
  noProblems(problems);
});
