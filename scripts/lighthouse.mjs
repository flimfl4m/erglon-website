// npm run lighthouse: Lighthouse, mobile and desktop, on Home, Products, one product, one
// post and Contact, in English and Bulgarian, against the local site. Reports go to qa/lighthouse/ (HTML and JSON per
// run, summary.md for all of them).
//   Targets: Performance ≥ 95, Accessibility 100, Best Practices 100, SEO 100.
//   Byte budgets, from the requests Lighthouse saw (nothing is touched, so this is "before interaction"), with each
//   file gzipped as a web server would send it: Home HTML ≤ 30 KB, CSS ≤ 35 KB, JS ≤ 170 KB; other pages JS ≤ 150 KB.
//   three.js must not load during a run.
//   node scripts/lighthouse.mjs [--base URL] [--only home,contact] [--langs en] [--forms mobile] [--runs 3] [--label name]
// Each page runs --runs times (default 3) and the median run by Performance score is the one kept and judged, as
// Lighthouse's documentation advises: on a fast local server one frame more or less before the largest paint moves
// a mobile score by up to ten points. Every run's score is in the summary.
// --base defaults to `npm run preview` (PHP's own server, which sends nothing compressed: Lighthouse's timings
// there include uncompressed transfers). `--base http://127.0.0.1:4534` measures the Apache of
// `npm run check:htaccess -- --keep`, which compresses as a host would.
import lighthouse from 'lighthouse';
import desktopConfig from 'lighthouse/core/config/desktop-config.js';
import * as chromeLauncher from 'chrome-launcher';
import { chromium } from 'playwright';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const ROOT = join(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const argv = process.argv.slice(2);
const arg = (name, def) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : def);
const BASE = arg('base', `http://127.0.0.1:${process.env.PORT || 4530}`).replace(/\/$/, '');
const OUT = join(ROOT, 'qa/lighthouse', arg('label', ''));
const PAGES = {
  home: '/',
  products: '/products/',
  product: '/product/truvision-640-pro/',
  // A notice with a cover, the EU logo and documents: in English a translation, in Bulgarian the original.
  post: '/dostavka-na-senzori/',
  contact: '/contact-us/',
};
const only = arg('only', Object.keys(PAGES).join(',')).split(',');
const LANGS = arg('langs', 'en,bg').split(',');
const FORMS = arg('forms', 'mobile,desktop').split(',');
const RUNS = Math.max(1, Number(arg('runs', '3')));
const TARGET = { performance: 95, accessibility: 100, 'best-practices': 100, seo: 100 };
const KB = 1024;
const BUDGET = { home: { document: 30 * KB, stylesheet: 35 * KB, script: 170 * KB }, other: { script: 150 * KB } };

mkdirSync(OUT, { recursive: true });
const health = await fetch(`${BASE}/robots.txt`).catch(() => null);
if (!health?.ok) {
  console.error(`lighthouse: nothing answers on ${BASE}: start it with npm run preview`);
  process.exit(2);
}

/** The bytes a server sends for a file of this site: gzipped as a web server would (text only). */
const gzCache = new Map();
function sentBytes(url) {
  const u = new URL(url);
  let path = decodeURIComponent(u.pathname);
  if (path.endsWith('/')) path += 'index.html';
  const file = join(DIST, path);
  if (!existsSync(file)) return null;
  if (!gzCache.has(file)) {
    const buf = readFileSync(file);
    gzCache.set(file, /\.(html|js|css|json|svg|xml|txt|webmanifest)$/.test(file) ? gzipSync(buf, { level: 6 }).length : buf.length);
  }
  return gzCache.get(file);
}

const chrome = await chromeLauncher.launch({
  chromePath: chromium.executablePath(),
  chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run'],
});
const rows = [];
let failures = 0;
try {
  for (const lang of LANGS) {
    for (const name of only) {
      const path = (lang === 'en' ? '' : `/${lang}`) + PAGES[name];
      for (const form of FORMS) {
        const url = BASE + path;
        const flags = { port: chrome.port, output: ['html', 'json'], logLevel: 'error', onlyCategories: Object.keys(TARGET), locale: 'en' };
        const runs = [];
        for (let i = 0; i < RUNS; i++) runs.push(await lighthouse(url, flags, form === 'desktop' ? desktopConfig : undefined));
        const perf = (r) => r.lhr.categories.performance?.score ?? 0;
        const allScores = runs.map((r) => Math.round(perf(r) * 100));
        const result = [...runs].sort((a, b) => perf(a) - perf(b))[Math.floor((runs.length - 1) / 2)];
        const lhr = result.lhr;
        const stem = `${lang}-${name}-${form}`;
        writeFileSync(join(OUT, `${stem}.report.html`), result.report[0]);
        writeFileSync(join(OUT, `${stem}.report.json`), result.report[1]);

        const scores = Object.fromEntries(Object.keys(TARGET).map((k) => [k, Math.round((lhr.categories[k]?.score ?? 0) * 100)]));
        const missed = Object.entries(TARGET)
          .filter(([k, t]) => scores[k] < t)
          .map(([k]) => {
            // The audits that cost points in this category, for the summary.
            const refs = lhr.categories[k].auditRefs.filter((r) => r.weight > 0 && (lhr.audits[r.id].score ?? 1) < 1);
            return `${k}: ${refs.map((r) => r.id).join(', ')}`;
          });

        // Bytes by type, as sent, for this site's own files.
        const items = lhr.audits['network-requests']?.details?.items ?? [];
        const bytes = { document: 0, stylesheet: 0, script: 0 };
        const notes = [];
        for (const it of items) {
          if (!it.url.startsWith(BASE)) continue;
          if (/\/assets\/stage-[\w-]+\.js$/.test(it.url)) notes.push('three.js loaded');
          const type = { Document: 'document', Stylesheet: 'stylesheet', Script: 'script' }[it.resourceType];
          if (!type) continue;
          const b = sentBytes(it.url) ?? it.transferSize ?? 0;
          bytes[type] += b;
        }
        const budget = name === 'home' ? BUDGET.home : BUDGET.other;
        for (const [type, max] of Object.entries(budget)) if (bytes[type] > max) notes.push(`${type} ${(bytes[type] / KB).toFixed(1)} KB > ${max / KB} KB`);

        const lcp = lhr.audits['largest-contentful-paint']?.displayValue ?? '';
        const tbt = lhr.audits['total-blocking-time']?.displayValue ?? '';
        const cls = lhr.audits['cumulative-layout-shift']?.displayValue ?? '';
        const ok = missed.length === 0 && notes.length === 0;
        if (!ok) failures++;
        rows.push({ stem, path, form, scores, allScores, lcp, tbt, cls, bytes, missed, notes, ok });
        console.log(
          `${ok ? 'ok  ' : 'MISS'} ${stem.padEnd(22)} P${scores.performance}${RUNS > 1 ? ` (${allScores.join('/')})` : ''} A${scores.accessibility} BP${scores['best-practices']} SEO${scores.seo}` +
            `  LCP ${lcp} TBT ${tbt} CLS ${cls}  JS ${(bytes.script / KB).toFixed(1)} KB CSS ${(bytes.stylesheet / KB).toFixed(1)} KB HTML ${(bytes.document / KB).toFixed(1)} KB` +
            (missed.length ? `\n       ${missed.join('\n       ')}` : '') +
            (notes.length ? `\n       ${notes.join('; ')}` : ''),
        );
      }
    }
  }
} finally {
  await chrome.kill();
}

const md = [
  `# Lighthouse, ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
  '',
  `Against ${BASE}. Lighthouse ${JSON.parse(readFileSync(join(ROOT, 'node_modules/lighthouse/package.json'), 'utf8')).version}, Chromium headless, ${RUNS} run(s) per page: the median run by Performance is kept (its scores and metrics below; every run's Performance in brackets). Bytes are this site's files gzipped as a server sends them.`,
  '',
  '| Run | Perf | A11y | BP | SEO | LCP | TBT | CLS | JS KB | CSS KB | HTML KB | Notes |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ...rows.map(
    (r) =>
      `| ${r.stem} | ${r.scores.performance}${r.allScores.length > 1 ? ` (${r.allScores.join(', ')})` : ''} | ${r.scores.accessibility} | ${r.scores['best-practices']} | ${r.scores.seo} | ${r.lcp} | ${r.tbt} | ${r.cls} | ` +
      `${(r.bytes.script / KB).toFixed(1)} | ${(r.bytes.stylesheet / KB).toFixed(1)} | ${(r.bytes.document / KB).toFixed(1)} | ${[...r.missed, ...r.notes].join('; ')} |`,
  ),
  '',
].join('\n');
writeFileSync(join(OUT, 'summary.md'), md);
console.log(`lighthouse: ${rows.length - failures}/${rows.length} runs meet every target; reports in ${OUT.replace(ROOT + '/', '')}/`);
process.exit(failures ? 1 : 0);
