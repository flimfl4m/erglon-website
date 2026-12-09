// npm run check:facts: the business facts (src/content/site.ts), read from the built and published site.
//   - The phone, email, address and map link appear exactly as in src/content/site.ts in the footer of every page and on the
//     contact page of every language.
//   - Strings from the old site that must not come back appear nowhere in dist/: the previous owner's names and
//     details, filler text, a wrong chip name, broken characters; and no opening hours.
//   - The CEO's own details appear on his card page only.
//   - No price on any product page: no currency or price word beside a number, in any language.
//   - The headline claims, the three-step story and the markets are on the English home page, word for word.
//   - Every seed post (content/news/<slug>.json) has a page in every language. On every version: the
//     original's publication date, in the page's language; the same pictures (the EU logos too) and every document,
//     under its original name. On the original's own page: its text exactly as recovered (bodyHtml) and no note. On
//     the others: its translation when the seed holds one (a news_translations row of database/seed.sql), with the
//     note that names the original (an unofficial translation for official notices) and links to it; else the
//     original, marked as such.
// The catalogue and news pages are written by the PHP publisher, so this starts the preview if it isn't running on
// this build. Like the product checks, the post checks expect the database the seed makes (db:reset; check:api
// leaves it so).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIST, LANGS, NEWS_SLUGS, PRODUCT_SLUGS, decode, ensurePublished, langOf, localize, pageFile, postOf, textOf, walk } from './lib/site.mjs';
import { ROOT } from './lib/docker.mjs';
import { parseHtml, squash, textOf as nodesText } from './lib/html.mjs';
import { intlDate } from './lib/php-format.mjs';

const FACTS = {
  phone: '+359 (898) 612-354',
  tel: 'tel:+359898612354',
  email: 'info@erglon.com',
  address: '7 Rozova Dolina Blvd, Kazanlak 6100, Bulgaria',
  map: 'https://maps.app.goo.gl/uhh3GrmWakjdVo3z6',
};
// Left over from the old site: the US details and hours are not used; "цm" is a broken µm, "六" a stray glyph.
const FORBIDDEN = ['advancedemc', 'AEMC', 'mCAR', 'Lorem', 'Atheros', 'цm', '六', '284-4777', '2844777', 'Cave Creek', 'openingHours', 'Mo–Su', 'Mo-Su'];
const CEO_ONLY = ['george@comerg.com', '16022848038', '284-8038', 'm.me/stantchev', 'linkedin.com/in/gstantchev'];
const CEO_PAGE = 'george-stantchev/index.html';
const CLAIMS = [
  'EU/NATO-Made', 'NDAA-Compliant', 'Open SDK', '12 µm', '<20 mK NETD', '60 Hz', 'Onboard AI', 'EU Manufacturing', 'Rapid Production', 'Low-SWaP-C', 'Short Lead Times',
  'OEM Customization', 'SENSE', 'PROCESS', 'UNDERSTAND', 'ERG1045', 'Pixel Lock', 'NPU Lock', 'UAV', 'C-UAS', 'Defense', 'Robotics', 'OEM Imaging',
];
const PRICE_WORDS = 'price|prices|pricing|prix|tarif|preis|preise|prezzo|prezzi|precio|precios|ціна|ціни|вартість|цена|цени';
const PRICE = [
  /[$€£]\s?\d/,
  /\d\s?[$€£]/,
  /\b(?:USD|EUR|BGN|UAH)\s?\d/,
  /\d\s?(?:USD|EUR|BGN|UAH|лв)\b/,
  new RegExp(`(?<![\\p{L}])(?:${PRICE_WORDS})(?![\\p{L}])[^\\p{L}\\d]{0,12}\\d`, 'iu'),
];

const problems = [];
const problem = (file, msg) => problems.push(`${file}: ${msg}`);

await ensurePublished();
const files = walk(DIST);
const TEXT = /\.(html?|js|mjs|css|json|xml|txt|svg|webmanifest|vcf|php|md|csv)$/i;
let pages = 0;
let footers = 0;
let products = 0;
let posts = 0;

for (const rel of files) {
  if (rel.startsWith('uploads/')) continue; // the preview's uploads mount: admin test files, not the site
  const isText = TEXT.test(rel);
  const raw = isText ? readFileSync(join(DIST, rel), 'utf8') : readFileSync(join(DIST, rel)).toString('latin1');
  for (const s of FORBIDDEN) if (raw.includes(s)) problem(rel, `contains "${s}"`);
  if (!/\.html$/.test(rel)) continue;

  const html = raw;
  const decoded = decode(html);
  if (rel !== CEO_PAGE) for (const s of CEO_ONLY) if (decoded.includes(s)) problem(rel, `shows the CEO's "${s}" (it belongs on /george-stantchev/ only)`);
  if (/http-equiv="refresh"/.test(html) || rel.startsWith('admin/') || rel.startsWith('private/')) continue;
  pages++;

  // The footer of every page.
  const f = /<footer\b[\s\S]*?<\/footer>/.exec(html);
  if (!f) problem(rel, 'has no footer');
  else {
    footers++;
    const text = textOf(f[0]);
    for (const k of ['phone', 'email', 'address']) if (!text.includes(FACTS[k])) problem(rel, `footer lacks the ${k} "${FACTS[k]}"`);
    for (const k of ['tel', 'map']) if (!f[0].includes(`href="${FACTS[k]}"`)) problem(rel, `footer lacks the link ${FACTS[k]}`);
    if (!f[0].includes(`href="mailto:${FACTS.email}"`)) problem(rel, `footer lacks the link mailto:${FACTS.email}`);
  }

  // Product pages: no prices.
  const pm = /^(?:(?:fr|de|uk|it|es|bg)\/)?product\/([a-z0-9-]+)\/index\.html$/.exec(rel);
  if (pm && PRODUCT_SLUGS.includes(pm[1])) {
    products++;
    const main = /<main\b[\s\S]*?<\/main>/.exec(html)?.[0] ?? html;
    const text = textOf(main);
    for (const re of PRICE) {
      const m = re.exec(text);
      if (m) problem(rel, `a price? "…${text.slice(Math.max(0, m.index - 40), m.index + 40)}…"`);
    }
  }

  // Post pages: one per seed post and language. (Posts may quote amounts in лв.: the price rule is for products.)
  if (postOf(rel)) posts++;
}

// The contact page of every language.
for (const lang of LANGS) {
  const rel = `${lang === 'en' ? '' : `${lang}/`}contact-us/index.html`;
  const html = readFileSync(join(DIST, rel), 'utf8');
  const main = /<main\b[\s\S]*?<\/main>/.exec(html)?.[0] ?? '';
  const text = textOf(main);
  if (!text.includes(FACTS.phone)) problem(rel, `lacks the phone "${FACTS.phone}"`);
  if (!text.includes(FACTS.email)) problem(rel, `lacks the email "${FACTS.email}"`);
  for (const href of [FACTS.tel, `mailto:${FACTS.email}`, FACTS.map]) if (!main.includes(`href="${href}"`)) problem(rel, `lacks the link ${href}`);
  // The address is set as three lines; read as one, it must be the one in site.ts.
  const a = /<address\b[^>]*>([\s\S]*?)<\/address>/.exec(main);
  const lines = a ? [...a[1].matchAll(/<span\b[^>]*>([^<]*)<\/span>/g)].map((m) => decode(m[1]).trim()).filter(Boolean) : [];
  if (lines.join(', ') !== FACTS.address) problem(rel, `address reads "${lines.join(', ')}"`);
}

// The English home page: the claims, the story and the markets, word for word (capitals aside).
{
  const text = textOf(readFileSync(join(DIST, 'index.html'), 'utf8')).toLowerCase();
  for (const c of CLAIMS) if (!text.includes(c.toLowerCase())) problem('index.html', `lacks "${c}"`);
}

// ---------- the seed posts, on every version ----------
// O is a post's page in its own language, V each of the other six. The strings are the ones PHP writes with.
const NEWS_STRINGS = Object.fromEntries(LANGS.map((l) => [l, JSON.parse(readFileSync(join(DIST, 'private/i18n', `${l}.json`), 'utf8')).news]));

// The versions the seed translates: "<post id> <lang>" for each news_translations row of database/seed.sql (npm run
// seed writes them from content/news/<slug>.<lang>.json). A seed made from the originals alone has none, and then
// every version but the original's own shows the original.
const SEEDED = new Set(
  [...readFileSync(join(ROOT, 'database/seed.sql'), 'utf8').matchAll(/^INSERT INTO news_translations \(post_id, locale\b[^)]*\) VALUES \((\d+), '([a-z]{2})'/gm)].map(
    (m) => `${m[1]} ${m[2]}`,
  ),
);

/** The inner HTML of the first div that carries the attribute `attr` (nested divs counted), or null. */
function divContent(html, attr) {
  const open = new RegExp(`<div\\b[^>]*\\s${attr}="[^"]*"[^>]*>`).exec(html);
  if (!open) return null;
  const start = open.index + open[0].length;
  const tags = /<div\b[^>]*>|<\/div>/g;
  tags.lastIndex = start;
  for (let depth = 1, m; (m = tags.exec(html)); ) {
    depth += m[0] === '</div>' ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index);
  }
  return null;
}

/** Every value of one attribute in a piece of HTML, decoded, in order. */
const attrValues = (html, name) => [...html.matchAll(new RegExp(`\\s${name}="([^"]*)"`, 'gi'))].map((m) => decode(m[1]));

/** A post body's text as a reader sees it, a space at block boundaries (scripts/lib/html.mjs, as check:news reads it). */
const bodyText = (html) => squash(nodesText(parseHtml(html)));

/** Where two texts first differ, with a little of each from there. */
function firstDifference(a, b) {
  let k = 0;
  while (k < a.length && a[k] === b[k]) k++;
  const from = Math.max(0, k - 30);
  return `at character ${k}: "${a.slice(from, k + 30)}" vs "${b.slice(from, k + 30)}"`;
}

/** A post's page in one language, in parts: the article's lang, its date, and the four blocks PHP fills. */
function postPage(slug, lang) {
  const rel = pageFile(localize(`/${slug}/`, lang));
  if (!existsSync(join(DIST, rel))) return null; // the count of post pages below says so
  const html = readFileSync(join(DIST, rel), 'utf8');
  const at = html.search(/<article\b/);
  if (at < 0) problem(rel, 'has no <article>');
  const article = at < 0 ? '' : html.slice(at);
  const time = /<time\b[^>]*\sdatetime="([^"]*)"[^>]*>([^<]*)<\/time>/i.exec(article);
  const page = { rel, lang: /^<article\b[^>]*\slang="([^"]*)"/.exec(article)?.[1] ?? '', dateIso: decode(time?.[1] ?? ''), dateText: decode(time?.[2] ?? '') };
  for (const part of ['note', 'cover', 'body', 'files']) {
    const inner = divContent(html, `data-post-${part}`);
    if (inner === null) problem(rel, `has no [data-post-${part}]`);
    page[part] = inner ?? '';
  }
  return page;
}

for (const slug of NEWS_SLUGS) {
  const post = JSON.parse(readFileSync(join(ROOT, 'content/news', `${slug}.json`), 'utf8'));
  const src = post.lang;
  const original = localize(`/${slug}/`, src);
  const docs = post.attachments.map((a) => a.href);
  const pictures = (page) => [...attrValues(page.cover, 'src'), ...attrValues(page.body, 'src')].filter((s) => s.startsWith(`/files/news/${slug}/`)).sort();
  const o = postPage(slug, src);
  if (!o) continue;

  // O: every picture of the post, the text exactly as recovered, no note; the documents its text doesn't link.
  const oPictures = pictures(o);
  if (o.lang !== src) problem(o.rel, `the article's lang is "${o.lang}": the original is in "${src}"`);
  if (textOf(o.note) !== '') problem(o.rel, `a note on the original: "${textOf(o.note)}"`);
  const unseen = post.pictures.map((p) => p.src).filter((s) => !oPictures.includes(s));
  if (unseen.length) problem(o.rel, `doesn't show ${unseen.join(', ')}`);
  const recovered = bodyText(post.bodyHtml);
  const shown = bodyText(o.body);
  if (shown !== recovered) problem(o.rel, `the text differs from content/news/${slug}.json bodyHtml ${firstDifference(recovered, shown)}`);
  const linked = new Set(attrValues(o.body, 'href'));
  const oDocs = attrValues(o.files, 'href');
  const oWant = docs.filter((h) => !linked.has(h));
  if (oDocs.join() !== oWant.join()) problem(o.rel, `lists the documents ${oDocs.join(', ') || '(none)'}, expected ${oWant.join(', ') || '(none)'}: those its text doesn't link`);

  for (const lang of LANGS) {
    const v = lang === src ? o : postPage(slug, lang);
    if (!v) continue;
    const date = intlDate(post.date, lang);
    if (v.dateIso !== post.date || v.dateText !== date) problem(v.rel, `dated ${v.dateIso} "${v.dateText}", expected the original's ${post.date} "${date}"`);
    if (lang === src) continue;

    // V: its translation when the seed holds one, else the original; the same pictures; every document, with its
    // original name; the note.
    const own = SEEDED.has(`${post.id} ${lang}`);
    const textLang = own ? lang : src;
    const why = own ? `database/seed.sql holds its translation, from content/news/${slug}.${lang}.json` : 'database/seed.sql holds no translation, so the original';
    if (v.lang !== textLang) problem(v.rel, `the article's lang is "${v.lang}", expected "${textLang}" (${why})`);
    const vPictures = pictures(v);
    if (vPictures.join() !== oPictures.join()) problem(v.rel, `shows ${vPictures.join(', ') || 'no picture'}; the original shows ${oPictures.join(', ') || 'none'}`);
    const vDocs = attrValues(v.files, 'href');
    if (vDocs.join() !== docs.join()) problem(v.rel, `lists the documents ${vDocs.join(', ') || '(none)'}, not the post's ${docs.length} in order`);
    const filesText = textOf(v.files);
    for (const a of post.attachments) if (!filesText.includes(squash(a.label))) problem(v.rel, `doesn't show the document's original name "${a.label}"`);
    const s = NEWS_STRINGS[lang];
    const say = own ? (post.official ? s.officialFrom : s.translatedFrom)[src] : s.originalOnly[src];
    const note = textOf(v.note);
    if (!note.includes(squash(say))) problem(v.rel, `the note reads "${note}", expected "${say}"`);
    const toOriginal = [...v.note.matchAll(/<a\b[^>]*>/g)].some((m) => attrValues(m[0], 'href')[0] === original && attrValues(m[0], 'hreflang')[0] === src);
    if (own && !toOriginal) problem(v.rel, `the note doesn't link to the original (${original}, hreflang="${src}")`);
  }
}

const langsSeen = new Set(files.filter((f) => /contact-us\/index\.html$/.test(f)).map(langOf));
if (langsSeen.size !== LANGS.length) problems.push(`contact pages found for ${[...langsSeen].join(', ')} only`);
if (products < PRODUCT_SLUGS.length * LANGS.length) problems.push(`only ${products} product pages found (expected ${PRODUCT_SLUGS.length * LANGS.length})`);
if (posts !== NEWS_SLUGS.length * LANGS.length) problems.push(`${posts} post pages found (expected ${NEWS_SLUGS.length * LANGS.length}: every post in every language)`);

if (problems.length) {
  console.error(`check:facts: ${problems.length} problem(s)`);
  for (const p of problems.slice(0, 80)) console.error('  ' + p);
  if (problems.length > 80) console.error(`  … and ${problems.length - 80} more`);
  process.exit(1);
}
console.log(`check:facts: ${files.length} files; ${pages} pages, ${footers} footers, ${products} product pages, ${posts} post pages, ${LANGS.length} contact pages: all as in site.ts`);
