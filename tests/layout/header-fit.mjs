// The desktop header must fit on one line in every language at every width where it shows (>= 1120 px):
// no nav link wraps and nothing overflows the header row. node tests/layout/header-fit.mjs [base]
import { chromium } from 'playwright';

const BASE = process.argv[2] || 'http://127.0.0.1:4530';
const LANGS = ['en', 'fr', 'de', 'uk', 'it', 'es', 'bg'];
const WIDTHS = [1120, 1160, 1200, 1240, 1280, 1320, 1366, 1440, 1920];
const browser = await chromium.launch();
const page = await browser.newPage({ reducedMotion: 'reduce' });
let bad = 0;
for (const lang of LANGS) {
  await page.goto(`${BASE}/${lang === 'en' ? '' : lang + '/'}products/`, { waitUntil: 'load' });
  await page.waitForSelector('.site-header__inner');
  const row = [];
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: 800 });
    const r = await page.evaluate(() => {
      const inner = document.querySelector('.site-header__inner');
      const links = [...document.querySelectorAll('.site-nav__link')];
      const cta = document.querySelector('.site-header .header-cta');
      const wrapped = links.filter((a) => a.getBoundingClientRect().height > 46).map((a) => a.textContent.trim());
      const right = Math.max(...[...inner.children].map((c) => c.getBoundingClientRect().right));
      const box = inner.getBoundingClientRect();
      const style = getComputedStyle(inner);
      const limit = box.right - parseFloat(style.paddingRight);
      const navShown = getComputedStyle(document.querySelector('.site-nav')).display !== 'none';
      const ctaRect = cta?.getBoundingClientRect();
      return { navShown, wrapped, over: Math.round(right - limit), ctaH: Math.round(ctaRect?.height ?? 0), docOver: document.documentElement.scrollWidth - innerWidth };
    });
    const ok = r.wrapped.length === 0 && r.over <= 0 && r.docOver <= 0;
    if (!ok) bad++;
    row.push(`${w}:${ok ? 'ok' : `✗(over ${r.over}${r.wrapped.length ? ' wrap ' + r.wrapped.join('/') : ''})`}`);
  }
  console.log(lang.padEnd(3), row.join('  '));
}
await browser.close();
console.log(bad ? `header-fit: ${bad} problem(s)` : 'header-fit: all good');
process.exit(bad ? 1 : 0);
