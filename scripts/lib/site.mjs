// Helpers for the checks that read the built site (check:facts, check:links, check:htaccess).
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, sh } from './docker.mjs';

export const DIST = join(ROOT, 'dist');
export const PORT = Number(process.env.PORT || 4530);
export const BASE = `http://127.0.0.1:${PORT}`;
export const LANGS = ['en', 'fr', 'de', 'uk', 'it', 'es', 'bg'];

/** The seed items of a content folder: <slug>.json, never a translation (<slug>.<lang>.json). */
const seedSlugs = (dir) =>
  readdirSync(join(ROOT, dir))
    .filter((f) => /^[a-z0-9-]+\.json$/.test(f) && !/\.(en|fr|de|uk|it|es|bg)\.json$/.test(f))
    .map((f) => f.replace(/\.json$/, ''));
export const PRODUCT_SLUGS = seedSlugs('content/catalog/products');
/** The seed posts (content/news/<slug>.json). The publisher writes each of them in all seven languages. */
export const NEWS_SLUGS = seedSlugs('content/news');

/** A page's address in a language: localize('/covid-19/', 'de') → '/de/covid-19/'. */
export const localize = (rest, lang) => (lang === 'en' ? rest : `/${lang}${rest}`);

/** The file in dist/ that a page's address is served from: pageFile('/de/covid-19/') → 'de/covid-19/index.html'. */
export const pageFile = (path) => `${path.slice(1)}index.html`;

/** The seed post that a file in dist/ is a page of ('de/covid-19/index.html' → 'covid-19'), else null. */
export function postOf(rel) {
  const m = /^(?:(?:fr|de|uk|it|es|bg)\/)?([a-z0-9][a-z0-9-]{0,119})\/index\.html$/.exec(rel);
  return m && NEWS_SLUGS.includes(m[1]) ? m[1] : null;
}

/** Every file under `dir`, as paths relative to it (forward slashes). */
export function walk(dir, base = dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p, base));
    else out.push(relative(base, p).split('\\').join('/'));
  }
  return out;
}

/** The publisher's record of the files it wrote (dist/private/state/published.json), or null before its first run. */
export function publishedRecord() {
  const f = join(DIST, 'private/state/published.json');
  if (!existsSync(f)) return null;
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * The PHP publisher, not the build, writes these into dist/:
 *   - the catalogue: products/ and product/<slug>/ in every language, sitemap-products.xml;
 *   - the news: every post in every language, news/ in every language, sitemap-news.xml.
 * Make sure the preview is running on this build and has published: restart it (without rebuilding) when it is down
 * or older than dist/, otherwise ask it to sync. Then throw, listing what is missing, unless every seed product has
 * its page, every seed post has its page in all seven languages, the publisher's record lists the seven news pages
 * (the build's own news pages only load the list) and sitemap-news.xml lists a post.
 */
export async function ensurePublished() {
  const build = JSON.parse(readFileSync(join(DIST, 'private/build.json'), 'utf8'));
  const r = spawnSync('docker', ['inspect', '-f', '{{.State.Running}} {{.State.StartedAt}}', 'erglon-php'], { encoding: 'utf8' });
  const [running, startedAt] = r.status === 0 ? r.stdout.trim().split(' ') : ['false', ''];
  const started = Date.parse(startedAt.replace(/(\.\d{3})\d*Z$/, '$1Z'));
  const fresh = running === 'true' && started > Date.parse(build.built);
  if (!fresh) {
    console.log('starting the preview on this build (npm run preview -- --no-build) so the publisher writes the catalogue and the news');
    sh('node', ['scripts/preview.mjs', '--no-build']);
  } else {
    const res = await fetch(`${BASE}/api/sync.php`);
    const s = await res.json();
    if (s.build !== build.id) throw new Error(`the preview publishes build ${s.build}, dist/ is ${build.id}`);
  }
  const missing = [];
  for (const slug of PRODUCT_SLUGS) if (!existsSync(join(DIST, 'product', slug, 'index.html'))) missing.push(`/product/${slug}/`);
  for (const slug of NEWS_SLUGS) {
    for (const lang of LANGS) {
      const path = localize(`/${slug}/`, lang);
      if (!existsSync(join(DIST, pageFile(path)))) missing.push(path);
    }
  }
  const record = publishedRecord();
  const files = record?.files && typeof record.files === 'object' ? record.files : {};
  for (const lang of LANGS) {
    const path = localize('/news/', lang);
    if (!Object.hasOwn(files, pageFile(path))) missing.push(`${path} (published.json doesn't list it)`);
  }
  const sitemap = join(DIST, 'sitemap-news.xml');
  if (!existsSync(sitemap) || !/<url>/.test(readFileSync(sitemap, 'utf8'))) missing.push('sitemap-news.xml (no post in it)');
  if (missing.length) {
    const parts = record?.parts && typeof record.parts === 'object' ? Object.entries(record.parts).map(([k, v]) => `${k} ${v}`).join(', ') : 'none yet';
    const shown = missing.slice(0, 20).join(', ') + (missing.length > 20 ? `, … and ${missing.length - 20} more` : '');
    throw new Error(`the publisher has not written everything (its last run: ${parts}); ${missing.length} missing: ${shown}`);
  }
}

/** The text a reader sees in a piece of HTML: no tags, scripts or styles; entities decoded; spaces collapsed. */
export function textOf(html) {
  return decode(
    html
      .replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[\s\u00a0]+/g, ' ')
    .trim();
}

export function decode(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, '\u00a0')
    .replace(/&amp;/g, '&');
}

/** The language of a page from its path in dist/ ("de/contact-us/index.html" → "de"). */
export function langOf(rel) {
  const m = /^(fr|de|uk|it|es|bg)\//.exec(rel);
  return m ? m[1] : 'en';
}
