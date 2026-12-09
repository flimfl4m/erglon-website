// Screenshots of the admin for docs/ADMIN-GUIDE.md, against `npm run preview`.
// Starts from a fresh site (seed database, no admin) and leaves one behind. PNGs go to qa/screens/admin/
// (git-ignored, for review); the guide's copies go to docs/admin-guide/ as WebP so the committed guide shows them.
//   node scripts/admin-screens.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { BASE, DIST, ROOT, clearRateLimits, fetchDrained, resetSite, sqlNum } from '../tests/api/lib.mjs';
import { readFileSync } from 'node:fs';

const QA = join(ROOT, 'qa/screens/admin');
const DOCS = join(ROOT, 'docs/admin-guide');
mkdirSync(QA, { recursive: true });
mkdirSync(DOCS, { recursive: true });
const OWNER = { name: 'Georgi Ivanov', email: 'owner@example.com', password: 'a long and memorable sentence' };

await resetSite();
clearRateLimits();
const enquiries = [
  { form: 'quote', name: 'Maria Petrova', email: 'maria.petrova@example.com', company: 'Aerial Systems Ltd', product: 'truvision-640-pro', message: 'We need 40 cores with 19 mm lenses for a UAV programme. What is the lead time?' },
  { form: 'contact', name: 'Jonas Weber', email: 'j.weber@example.com', topic: 'engineering', message: 'Can the ERG1045 run our own detection model? Please call me this week.' },
  { form: 'docs', name: 'Luca Romano', email: 'luca@example.com', company: 'Romano Optics', country: 'Italy', product: 'truvision-640-pro', document: String(sqlNum("SELECT d.id FROM product_documents d JOIN products p ON p.id = d.product_id WHERE p.slug = 'truvision-640-pro' ORDER BY d.id LIMIT 1")) },
];
for (const e of enquiries) {
  const r = await fetchDrained(`${BASE}/api/enquiry.php`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ ...e, consent: '1', _elapsed: '9000', lang: 'en', page: '/contact-us/' }) });
  if (!r.ok) throw new Error('sample enquiry failed: ' + r.status + ' ' + r.body.toString());
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
const page = await ctx.newPage();
// Leaving the half-filled "Add product" form asks "Leave without saving them?" (window.confirm): yes.
page.on('dialog', (d) => void d.accept());
const shots = [];
async function shot(name, { full = false } = {}) {
  await page.waitForFunction(() => !document.querySelector('.loading'), null, { timeout: 15000 });
  await page.addStyleTag({ content: '.toasts{display:none!important}' });
  await page.waitForTimeout(300);
  const path = join(QA, `${name}.png`);
  await page.screenshot({ path, fullPage: full });
  shots.push(name);
}
async function go(hash, heading) {
  await page.goto(`${BASE}/admin/#${hash}`);
  if (heading) await page.getByRole('heading', { level: 1, name: heading }).waitFor();
}

await page.goto(`${BASE}/admin/`);
await page.getByRole('heading', { name: 'Set up the admin' }).waitFor();
await shot('01-setup');
const token = readFileSync(join(DIST, 'private/state/setup-token.txt'), 'utf8').trim();
await page.getByLabel('Setup token').fill(token);
await page.getByLabel('Your name').fill(OWNER.name);
await page.getByLabel('Email').fill(OWNER.email);
await page.getByLabel('Password').fill(OWNER.password);
await page.getByRole('button', { name: 'Create owner account' }).click();
await page.getByRole('heading', { level: 1, name: 'Dashboard' }).waitFor();
await shot('02-dashboard');

await go('/products', 'Products');
await shot('03-products');
await go('/products/new', 'Add product');
await page.getByLabel(/^Name/).fill('TruVision 384 Mini');
await page.getByLabel(/^Category/).selectOption({ label: 'Thermal Cores & Components' });
await page.getByLabel(/^Summary/).fill('A 384 × 288 LWIR core for small drones, with a 12 µm detector.');
await page.getByRole('textbox', { name: /^Description/ }).fill('## Overview\n\nThe **TruVision 384 Mini** is our smallest core.\n\n- 384 × 288 detector\n- 12 µm pixel pitch');
await shot('04-add-product', { full: true });

await go('/products/1', 'TruVision 640 PRO');
await shot('05-editor-details');
await page.getByRole('tab', { name: /Specifications/ }).click();
await shot('06-editor-specs');
await page.getByRole('tab', { name: /Media/ }).click();
await page.locator('.media-item').first().waitFor();
await shot('07-editor-media');
await page.getByRole('tab', { name: /Documents/ }).click();
await shot('08-editor-documents');
await page.getByRole('tab', { name: /Translations/ }).click();
await page.getByRole('heading', { level: 2, name: 'French' }).waitFor();
await shot('09-editor-translations');
await page.getByRole('button', { name: 'Move to Trash' }).click();
await page.getByRole('dialog').waitFor();
await shot('10-trash-confirm');
await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

await go('/enquiries', 'Enquiries');
await shot('11-enquiries');
await page.getByRole('link', { name: /Maria Petrova/ }).first().click();
await page.getByRole('heading', { level: 1, name: 'Maria Petrova' }).waitFor();
await shot('12-enquiry');
await go('/categories', 'Categories');
await shot('13-categories');
await go('/users', 'Users');
await shot('14-users');
await go('/settings', 'Settings');
await shot('15-settings');
await page.getByRole('button', { name: 'Sign out' }).click();
await page.getByRole('heading', { name: 'Sign in' }).waitFor();
await shot('16-sign-in');
await browser.close();

for (const name of shots) {
  await sharp(join(QA, `${name}.png`)).webp({ quality: 80 }).toFile(join(DOCS, `${name}.webp`));
}
await resetSite();
console.log(`admin-screens: ${shots.length} screenshots in qa/screens/admin/ and docs/admin-guide/; site reset to the seed`);
