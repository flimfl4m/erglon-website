// The byte budgets before interaction, on every template: what the page loads without being touched,
// each of this site's files gzipped as a server sends it. three.js must not be among it. (Lighthouse checks the
// same on four pages; this keeps every template inside `npm run check`.)
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { BASE, DIST, TEMPLATES, EN_ONLY_TEMPLATES, at } from './helpers';

const KB = 1024;
const gz = new Map<string, number>();
function sent(path: string): number {
  const file = join(DIST, decodeURIComponent(path.endsWith('/') ? `${path}index.html` : path));
  if (!gz.has(file)) gz.set(file, gzipSync(readFileSync(file), { level: 6 }).length);
  return gz.get(file)!;
}

test('@desktop JavaScript, CSS and HTML before interaction stay within budget on every template', async ({ browser }) => {
  test.setTimeout(5 * 60_000);
  const report: string[] = [];
  for (const lang of ['en', 'bg']) {
    for (const t of [...TEMPLATES, ...(lang === 'en' ? EN_ONLY_TEMPLATES : [])]) {
      const path = at(t, lang);
      // A fresh context each time, so nothing comes from the cache unseen.
      const ctx = await browser.newContext({ viewport: { width: 412, height: 823 }, isMobile: true, hasTouch: true });
      const page = await ctx.newPage();
      const bytes = { script: 0, stylesheet: 0, document: 0 };
      const urls: string[] = [];
      page.on('requestfinished', (r) => {
        const type = r.resourceType() as keyof typeof bytes;
        if (!r.url().startsWith(BASE) || !(type in bytes)) return;
        const p = new URL(r.url()).pathname;
        urls.push(p);
        bytes[type] += sent(p);
      });
      await page.goto(path, { waitUntil: 'networkidle' });
      await ctx.close();
      const home = t === '/';
      const js = bytes.script / KB;
      report.push(`${path}: JS ${js.toFixed(1)} KB, CSS ${(bytes.stylesheet / KB).toFixed(1)} KB, HTML ${(bytes.document / KB).toFixed(1)} KB`);
      expect(js, `${path}: JavaScript`).toBeLessThanOrEqual(home ? 170 : 150);
      expect(urls.some((u) => /\/assets\/stage-[\w-]+\.js$/.test(u)), `${path}: three.js loaded before interaction`).toBe(false);
      if (home) {
        expect(bytes.stylesheet / KB, `${path}: CSS`).toBeLessThanOrEqual(35);
        expect(bytes.document / KB, `${path}: HTML`).toBeLessThanOrEqual(30);
      }
    }
  }
  test.info().annotations.push({ type: 'budgets', description: report.join('\n') });
});
