// npm run screens: full-page screenshots of the public pages in the given languages and
// widths, and a layout report made in the page itself:
//   overflow   something visible sticks out past the edge of the screen (or the page scrolls sideways);
//   cut        text cut off by its box (overflow hidden or clip), sideways or downwards;
//   broken     a word split across two lines with no hyphen in a heading, button, label, tab, badge or table header;
//   hyphen     a word hyphenated there although it would fit on a line of its own.
//   node scripts/screens.mjs [--langs de,uk,bg] [--widths 360,1366] [--only home,products] [--no-shots] [--motion] [--base URL]
// Shots: qa/screens/<lang>/<width>/<page>.png. Report: qa/screens/report.json. Exits 1 when anything is found.
// Pages are shown with reduced motion, so the layout is the final one and nothing is caught mid-animation. With
// --motion they are shown with motion on (split headings, reveals), scrolled slowly so every animation has played.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const argv = process.argv.slice(2);
const arg = (name, def) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : def);
const BASE = arg('base', `http://127.0.0.1:${process.env.PORT || 4530}`);
const LANGS = arg('langs', 'en,fr,de,uk,it,es,bg').split(',');
const WIDTHS = arg('widths', '320,360,412,768,1024,1366,1920').split(',').map(Number);
const ONLY = arg('only', '') ? arg('only', '').split(',') : null;
const SHOTS = !argv.includes('--no-shots');
const MOTION = argv.includes('--motion');
const OUT = join(ROOT, 'qa/screens');

/** [name, path, languages (all when omitted)] */
const PAGES = [
  ['home', '/'],
  ['about', '/about-us/'],
  ['products', '/products/'],
  ['product-640-pro', '/product/truvision-640-pro/'],
  ['product-hd3840', '/product/hd3840/'],
  ['product-erg-1045', '/product/erg-1045/'],
  ['product-components', '/product/automotive-components/'],
  ['oled', '/oled-displays/'],
  ['processors', '/next-level-media-processors/'],
  ['news', '/news/'],
  ['contact', '/contact-us/'],
  ['terms', '/terms-and-conditions/'],
  ['privacy', '/privacy-policy/'],
  ['404', '/404/'],
  ['ceo', '/george-stantchev/', ['en']],
  // Posts exist in all seven languages (the original in its own, a translation in each of the others): the long
  // English article, and two Bulgarian ones (a list of documents; a post with two logo images).
  ['post-en', '/the-evolution-of-compact-thermal-cores-and-ai-enhanced-multi-spectrum-vision-for-tactical-dominance/'],
  ['post-bg', '/el-module/'],
  ['post-bg-2', '/dostavka-na-senzori/'],
];
const localize = (path, lang) => (lang === 'en' ? path : `/${lang}${path}`);

/** Runs in the page: returns the problems found. */
function inspect(screenWidth) {
  const vw = Math.min(document.documentElement.clientWidth, screenWidth);
  const problems = [];
  const name = (el) => {
    const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    const text = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 50);
    return `${el.tagName.toLowerCase()}${cls}${text ? ` "${text}"` : ''}`;
  };
  const hidden = (el) => {
    if (el.closest('[hidden], [aria-hidden="true"], .sr-only, dialog:not([open]), template, noscript')) return true;
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return true;
    }
    return false;
  };
  // Against the screen's own width: on a phone, Chrome widens the layout viewport to fit content that sticks out
  // (even where body clips it), and clientWidth grows with it.
  const scrollRoot = Math.max(document.documentElement.scrollWidth, window.innerWidth, vw) - screenWidth;
  if (scrollRoot > 0) problems.push({ kind: 'overflow', what: `the page is ${scrollRoot}px wider than the screen` });

  const seen = new Set();
  for (const el of document.body.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue; // empty, or visually hidden on purpose (screen-reader text)
    const cs = getComputedStyle(el);
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    // Sticking out of the screen, after clipping by ancestors (body and html excluded: their clipping is the problem).
    if (r.right > vw + 1 || r.left < -1) {
      let left = r.left;
      let right = r.right;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const pcs = getComputedStyle(p);
        if (pcs.overflowX !== 'visible') {
          const pr = p.getBoundingClientRect();
          left = Math.max(left, pr.left);
          right = Math.min(right, pr.right);
        }
        if (pcs.position === 'fixed') break;
      }
      if (right > left && (right > vw + 1 || left < -1) && !hidden(el)) {
        // Report the outermost element only.
        let reported = false;
        for (let p = el.parentElement; p; p = p.parentElement) if (seen.has(p)) reported = true;
        if (!reported) {
          seen.add(el);
          problems.push({ kind: 'overflow', what: `${name(el)} reaches ${Math.round(left)}…${Math.round(right)} of ${vw}px` });
        }
      }
    }
    // Text cut off by its own box.
    if (ownText && (cs.overflowX === 'hidden' || cs.overflowX === 'clip') && el.scrollWidth > el.clientWidth + 1 && !hidden(el))
      problems.push({ kind: 'cut', what: `${name(el)} is ${el.scrollWidth - el.clientWidth}px too wide${cs.textOverflow === 'ellipsis' ? ' (ellipsis)' : ''}` });
    if (ownText && (cs.overflowY === 'hidden' || cs.overflowY === 'clip') && cs.webkitLineClamp === 'none' && el.scrollHeight > el.clientHeight + 2 && !hidden(el))
      problems.push({ kind: 'cut', what: `${name(el)} is ${el.scrollHeight - el.clientHeight}px too tall` });
  }

  // Words split across lines in short texts. A break after a hyphen that is already there ("Kfz-|Komponenten") is
  // normal. Hyphenation (hyphens: auto) is fine where the word can't fit on a line of its own; where it could, the
  // split is needless ("Bild-|gebung" in a hero). Any other split is overflow-wrap breaking a word with no hyphen.
  const SHORT = 'h1, h2, h3, h4, .btn, button, label, legend, th, dt, .tab, .badges li, .chip, .eyebrow, .site-nav__link, summary';
  const fits = (block, parent, word) => {
    const probe = document.createElement('span');
    probe.textContent = word.replace(/[-\u2010]$/, '');
    probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;left:0;top:0';
    parent.appendChild(probe);
    const w = probe.getBoundingClientRect().width;
    probe.remove();
    const cs = getComputedStyle(block);
    return w <= block.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 1; // as fitHyphens
  };
  for (const el of document.body.querySelectorAll(SHORT)) {
    if (hidden(el)) continue;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const m of node.textContent.matchAll(/[^\s\-\u2010]+[-\u2010]?/g)) {
        const range = document.createRange();
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        const tops = new Set([...range.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top / 4)));
        if (tops.size < 2) continue;
        const auto = getComputedStyle(node.parentElement).hyphens === 'auto';
        if (!fits(el, node.parentElement, m[0])) {
          if (!auto) problems.push({ kind: 'broken', what: `"${m[0]}" (too long for its line, split with no hyphen) in ${name(el)}` });
        } else problems.push({ kind: auto ? 'hyphen' : 'broken', what: `"${m[0]}" ${auto ? 'hyphenated' : 'split'} although it fits on a line, in ${name(el)}` });
      }
    }
  }
  return problems;
}

const browser = await chromium.launch();
const report = {};
let count = 0;
for (const width of WIDTHS) {
  // Below 768 px, a phone: touch, and a layout viewport that grows to fit anything that sticks out.
  const ctx = await browser.newContext({
    viewport: { width, height: width < 768 ? 800 : 900 },
    reducedMotion: MOTION ? 'no-preference' : 'reduce',
    deviceScaleFactor: 1,
    isMobile: width < 768,
    hasTouch: width < 768,
  });
  const page = await ctx.newPage();
  for (const lang of LANGS) {
    for (const [pageName, path, langs] of PAGES) {
      if (langs && !langs.includes(lang)) continue;
      if (ONLY && !ONLY.includes(pageName)) continue;
      const url = BASE + localize(path, lang);
      const res = await page.goto(url, { waitUntil: 'networkidle' });
      if (!res || (res.status() !== 200 && !(pageName === '404' && res.status() === 404))) {
        (report[`${lang} ${width} ${pageName}`] ??= []).push({ kind: 'http', what: `${url} answered ${res?.status()}` });
        continue;
      }
      await page.locator('.site-header__inner').waitFor();
      // Sections with content-visibility: auto aren't rendered away from the viewport, which a full-page shot (and
      // the measurements) would see as empty: render everything, in this test page only.
      await page.addStyleTag({ content: '*, *::before, *::after { content-visibility: visible !important; }' });
      await page.evaluate(() => document.fonts.ready);
      // Bring lazy images in (and, with motion, play every reveal), then back to the top.
      await page.evaluate(async (motion) => {
        for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight / (motion ? 3 : 1)) {
          scrollTo(0, y);
          await new Promise((r) => setTimeout(r, motion ? 250 : 60));
        }
        if (motion) await new Promise((r) => setTimeout(r, 1500));
        scrollTo(0, 0);
      }, MOTION);
      await page.waitForTimeout(MOTION ? 1200 : 250);
      const problems = await page.evaluate(inspect, width);
      if (problems.length) report[`${lang} ${width} ${pageName}`] = problems;
      if (SHOTS) {
        const dir = join(OUT, lang, String(width));
        mkdirSync(dir, { recursive: true });
        await page.screenshot({ path: join(dir, `${pageName}.png`), fullPage: true });
      }
      count++;
    }
  }
  await ctx.close();
}
await browser.close();

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
for (const [where, list] of Object.entries(report)) {
  console.log(`\n${where}`);
  for (const p of list.slice(0, 12)) console.log(`  ${p.kind.padEnd(8)} ${p.what}`);
  if (list.length > 12) console.log(`  … and ${list.length - 12} more`);
}
const found = Object.values(report).reduce((n, l) => n + l.length, 0);
console.log(`\nscreens: ${count} pages${SHOTS ? ` (shots in qa/screens/)` : ''}, ${found ? `${found} problem(s)` : 'no layout problems'}`);
process.exit(found ? 1 : 0);
