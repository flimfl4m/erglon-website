// The admin happy path end to end: first owner → add a product with an image →
// publish → see it on /products/ and at its address → trash it → it's gone. Starts from a fresh site.
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { DIST, clearRateLimits, resetSite } from '../api/lib.mjs';

test.describe.configure({ mode: 'serial' });

const RUN = Date.now().toString(36).slice(-5);
const NAME = `E2E Core ${RUN}`;
const SLUG = `e2e-core-${RUN}`;
const OWNER = { name: 'Olga Owner', email: 'owner@example.com', password: 'correct horse battery staple' };

function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  return problems;
}

test.beforeAll(async () => {
  await resetSite();
  clearRateLimits();
});

test('@desktop admin: first owner, add a product with an image, publish, see it live, trash it', async ({ page, context }) => {
  const problems = watchConsole(page);

  // First visit: the setup screen asks for the token the server wrote to private/state/.
  await page.goto('/admin/');
  await expect(page.getByRole('heading', { name: 'Set up the admin' })).toBeVisible();
  const token = readFileSync(join(DIST, 'private/state/setup-token.txt'), 'utf8').trim();
  await page.getByLabel('Setup token').fill(token);
  await page.getByLabel('Your name').fill(OWNER.name);
  await page.getByLabel('Email').fill(OWNER.email);
  await page.getByLabel('Password').fill(OWNER.password);
  await page.getByRole('button', { name: 'Create owner account' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

  // Add a product: details first, saved as a draft.
  await page.getByRole('link', { name: 'Add product' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Add product' })).toBeVisible();
  await page.getByLabel(/^Name/).fill(NAME);
  await page.getByLabel(/^Category/).selectOption({ label: 'Thermal Cores & Components' });
  await page.getByLabel(/^Summary/).fill('A test core added by the end-to-end test.');
  await page.getByRole('textbox', { name: /^Description/ }).fill('## Overview\n\nAdded by **Playwright**.');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Saved as a draft.')).toBeVisible();
  await expect(page).toHaveURL(/#\/products\/\d+$/);

  // Media: upload one real JPEG.
  await page.getByRole('tab', { name: /Media/ }).click();
  const jpeg = await sharp({ create: { width: 1800, height: 1200, channels: 3, background: { r: 20, g: 40, b: 90 } } })
    .composite([{ input: Buffer.from('<svg width="600" height="600"><circle cx="300" cy="300" r="260" fill="#f59e0b"/></svg>'), top: 300, left: 600 }])
    .jpeg()
    .toBuffer();
  await page.locator('input[type=file]').setInputFiles({ name: 'core.jpg', mimeType: 'image/jpeg', buffer: jpeg });
  await expect(page.getByLabel(/^Description \(alt text\)/)).toHaveValue(NAME);

  // Publish.
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText(/^Published\. Live at/)).toBeVisible();

  // Translate the summary into French (the other fields stay English until translated).
  await page.getByRole('tab', { name: /Translations/ }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'French' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Summary in French' }).fill('Un cœur de test ajouté par le test de bout en bout.');
  await page.getByRole('button', { name: 'Save French' }).click();
  const summaryField = page.locator('.tr-field').filter({ has: page.getByRole('textbox', { name: 'Summary in French' }) });
  await expect(summaryField.getByText('Translated', { exact: true })).toBeVisible();

  // The public site: the catalogue lists it, its own page shows it with the uploaded image.
  const site = await context.newPage();
  const siteProblems = watchConsole(site);
  await site.goto('/products/');
  await expect(site.locator('.pub-card', { hasText: NAME })).toBeVisible();
  await site.goto(`/product/${SLUG}/`);
  await expect(site.getByRole('heading', { level: 1 })).toHaveText(NAME);
  const hero = site.locator(`img[src*="/uploads/products/"]`).first();
  await expect(hero).toBeVisible();
  expect(await hero.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  await site.goto(`/de/product/${SLUG}/`);
  await expect(site.getByRole('heading', { level: 1 })).toHaveText(NAME);
  await site.goto(`/fr/product/${SLUG}/`);
  await expect(site.locator('.product-hero__summary')).toHaveText('Un cœur de test ajouté par le test de bout en bout.');
  await site.goto(`/bg/product/${SLUG}/`);
  await expect(site.locator('.product-hero__summary')).toHaveText('A test core added by the end-to-end test.');
  expect(siteProblems, 'no console errors or warnings on the public pages').toEqual([]);

  // Trash it from the editor.
  await page.getByRole('button', { name: 'Move to Trash' }).click();
  // The confirmation sits in the middle of the screen (Tailwind's preflight once pinned it to the corner).
  const box = await page.getByRole('dialog').boundingBox();
  const vp = page.viewportSize();
  expect(box && vp && Math.abs(box.x + box.width / 2 - vp.width / 2) < 2 && Math.abs(box.y + box.height / 2 - vp.height / 2) < 2, 'dialog centred').toBe(true);
  await page.getByRole('dialog').getByRole('button', { name: 'Move to Trash' }).click();
  await expect(page.getByText(`“${NAME}” moved to the Trash.`)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible();

  // Gone: its address reaches the 404 page, and the catalogue no longer lists it.
  await site.goto(`/product/${SLUG}/`);
  await expect(site).toHaveURL(/\/404\/$/);
  await site.goto('/products/');
  await expect(site.locator('.pub-card', { hasText: NAME })).toHaveCount(0);

  expect(problems, 'no console errors or warnings in the admin').toEqual([]);
});

test('@desktop a hostile product name is shown as text: no script runs, no CSP violation', async ({ page, playwright, baseURL }) => {
  const EVIL = `<img src=x onerror=alert(1)>"'</script>`;
  const slug = `e2e-evil-${RUN}`;
  // Sign in as the owner made by the first test and publish the product through the API.
  const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  const login = await api.post('/api/admin/session.php', { data: { action: 'login', email: OWNER.email, password: OWNER.password } });
  expect(login.status()).toBe(200);
  const csrf = (await login.json()).csrf as string;
  const post = (data: object) => api.post('/api/admin/products.php', { data, headers: { 'X-CSRF-Token': csrf } });
  const made = await post({ action: 'create', name: EVIL, slug, category_id: 1, summary: `${EVIL} summary`, highlights: [EVIL], specs: [{ title: EVIL, rows: [{ label: EVIL, value: EVIL }] }] });
  expect(made.status()).toBe(200);
  const id = (await made.json()).id as number;
  expect((await post({ action: 'publish', id })).status()).toBe(200);

  const dialogs: string[] = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  const problems = watchConsole(page);
  for (const prefix of ['', '/bg']) {
    await page.goto(`${prefix}/product/${slug}/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(EVIL);
    expect(await page.locator('img[src="x"]').count(), 'no <img> made from the name').toBe(0);
  }
  await page.goto('/products/');
  await expect(page.locator('.pub-card', { hasText: EVIL })).toHaveCount(1);
  expect(dialogs, 'no alert() ran').toEqual([]);
  expect(problems, 'no console errors (CSP violations are reported there)').toEqual([]);

  await post({ action: 'trash', id });
  await post({ action: 'delete', id });
  await api.dispose();
});

test('@desktop admin: every screen and every editor tab opens without an error', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/admin/');
  await page.getByLabel('Email').fill(OWNER.email);
  await page.getByLabel('Password').fill(OWNER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  const screens: [string, string | RegExp][] = [
    ['/products', 'Products'],
    ['/products/trash', 'Trash'],
    ['/products/new', 'Add product'],
    ['/categories', 'Categories'],
    ['/enquiries', 'Enquiries'],
    ['/subscribers', 'Subscribers'],
    ['/users', 'Users'],
    ['/settings', 'Settings'],
    ['/activity', 'Activity'],
    ['/account', 'Change password'],
  ];
  for (const [hash, h1] of screens) {
    await page.goto(`/admin/#${hash}`);
    await expect(page.getByRole('heading', { level: 1, name: h1 }), hash).toBeVisible();
  }
  // Every seed product's editor, every tab (seed data has every shape: tables, documents, translations).
  for (const id of [1, 2, 5, 11, 12, 20, 24, 29]) {
    await page.goto(`/admin/#/products/${id}`);
    await expect(page.locator('h1')).not.toBeEmpty();
    for (const tab of ['Specifications', 'Media', 'Documents', 'Translations']) {
      await page.getByRole('tab', { name: new RegExp(tab) }).click();
      await expect(page.locator('[role=tabpanel]').first()).not.toBeEmpty();
    }
    for (const lang of ['German', 'Ukrainian', 'Bulgarian']) {
      await page.getByRole('tab', { name: new RegExp(`^${lang}`) }).click();
      await expect(page.getByRole('heading', { level: 2, name: lang })).toBeVisible();
    }
  }
  // Category translations use the same panel.
  await page.goto('/admin/#/categories');
  await page.getByRole('button', { name: 'Translations' }).first().click();
  await expect(page.getByRole('heading', { level: 2, name: 'French' })).toBeVisible();
  expect(problems, 'no errors or warnings in the console').toEqual([]);
});

test.afterAll(async () => {
  await resetSite();
});
