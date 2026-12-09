// The phone action bar's buttons must fit their text in every language at 320, 360 and 412 px.
//   node tests/layout/action-bar-fit.mjs [base]
import { chromium } from 'playwright';

const BASE = process.argv[2] || 'http://127.0.0.1:4530';
const LANGS = ['en', 'fr', 'de', 'uk', 'it', 'es', 'bg'];
const PAGES = ['/', '/product/truvision-640-pro/', '/contact-us/'];
const browser = await chromium.launch();
const page = await browser.newPage({ reducedMotion: 'reduce', isMobile: true, hasTouch: true, viewport: { width: 320, height: 700 } });
let bad = 0;
for (const lang of LANGS) {
  const row = [];
  for (const path of PAGES) {
    await page.goto(`${BASE}${lang === 'en' ? '' : '/' + lang}${path}`, { waitUntil: 'load' });
    await page.waitForSelector('.site-header__inner');
    for (const w of [320, 360, 412]) {
      await page.setViewportSize({ width: w, height: 700 });
      const over = await page.evaluate(() =>
        [...document.querySelectorAll('.action-bar .btn')].filter((b) => getComputedStyle(b.closest('.action-bar')).display !== 'none').map((b) => b.scrollWidth - b.clientWidth).filter((d) => d > 0),
      );
      if (over.length) {
        bad++;
        row.push(`${path}@${w}: over ${over.join('/')}px`);
      }
    }
  }
  console.log(lang.padEnd(3), row.length ? row.join('  ') : 'ok');
}
await browser.close();
console.log(bad ? `action-bar-fit: ${bad} problem(s)` : 'action-bar-fit: all good');
process.exit(bad ? 1 : 0);
