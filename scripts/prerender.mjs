// Prerender: fills dist/index.html for every static page in every language, and writes the
// publisher's templates (product, catalogue, post and news), the default catalogue and news pages, redirect stubs,
// PHP strings (with each language's date and size format) and the sitemaps. No post page: PHP publishes the posts,
// and an address without a file reaches the app through the guard's fallback.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { phpFormat } from './lib/php-format.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const SITE = 'https://erglon.com';
const ssr = await import(pathToFileURL(join(ROOT, '.ssr/entry-server.js')).href);
const { render, templateData, ROUTES, LANGS, POST_SLUG_RE, stringsFor } = ssr;
const redirects = JSON.parse(readFileSync(join(ROOT, 'src/content/redirects.json'), 'utf8'));
const reserved = JSON.parse(readFileSync(join(ROOT, 'src/content/reserved.json'), 'utf8'));
const TEMPLATE = readFileSync(join(DIST, 'index.html'), 'utf8');
const BUILD_DATE = new Date().toISOString().slice(0, 10);

for (const ph of ['%%LANG%%', '%%PATH%%', '%%RENDER%%', '<!--app-guard-->', '<!--app-csp-->', '<!--app-head-->', '<!--app-html-->', '<!--app-data-->', '<!--app-preload-->']) {
  if (!TEMPLATE.includes(ph)) throw new Error(`dist/index.html lost the placeholder ${ph}`);
}
if (/<script(?![^>]*\btype="module")(?![^>]*\bsrc=)[^>]*>/.test(TEMPLATE.replace(/<!--[\s\S]*?-->/g, ''))) {
  throw new Error('dist/index.html has an inline script the CSP would block');
}

// ---------- top-level names no post can take (src/content/reserved.json) ----------
// The router, the guard, postbuild and PHP all go by this list, so it must hold every name the site uses at the top:
// checked before anything is written.
{
  const top = reserved.top;
  if (!Array.isArray(top) || top.some((n) => typeof n !== 'string')) throw new Error('src/content/reserved.json: "top" must be a list of names');
  if (JSON.stringify(top) !== JSON.stringify([...new Set(top)].sort())) throw new Error('src/content/reserved.json: keep "top" sorted and unique');
  const need = new Set(['x-template', 'admin', 'api', 'assets', 'files', 'icons', 'og', 'private', 'uploads', 'feed', 'wp-admin', 'wp-content', 'wp-includes', 'wp-json', ...LANGS]);
  for (const r of ROUTES) {
    const first = r.pattern.split('/')[1];
    if (first && !first.startsWith(':')) need.add(first);
  }
  for (const from of [...Object.keys(redirects.stubs), ...Object.keys(redirects.guard)]) {
    const first = from.split('/')[1];
    if (first && /^[\x21-\x7e]+$/.test(first)) need.add(first); // ASCII only: a Cyrillic name can't equal a post slug
  }
  const missing = [...need].filter((n) => !top.includes(n)).sort();
  if (missing.length) throw new Error(`src/content/reserved.json lacks ${missing.join(', ')}`);
}

// ---------- the guard (inline, first in <head>) ----------
// The post slug rule (src/lib/slug.ts) without its anchors, and the reserved names a slug-shaped address can meet.
if (POST_SLUG_RE.flags || !POST_SLUG_RE.source.startsWith('^') || !POST_SLUG_RE.source.endsWith('$')) throw new Error('prerender: POST_SLUG_RE must be a plain ^…$ pattern');
const SLUG = POST_SLUG_RE.source.slice(1, -1); // [a-z0-9][a-z0-9-]{0,119}
const reservedSlugs = reserved.top.filter((n) => POST_SLUG_RE.test(n));
// The guard's list, as JavaScript. 'x-template' is written with an escaped hyphen ("x\x2dtemplate", the same name to
// the browser), so that no page holds the post template's slug as text: in a published page, a bare 'x-template'
// would be a template leftover, and check:api looks for exactly that.
const reservedList = JSON.stringify(reservedSlugs).replace(/"x-template"/g, '"x\\x2dtemplate"');
const guardMap = redirects.guard;
const guard = `(function(){var d=document.documentElement,l=location;d.classList.add('js');` +
  `function heal(){try{if(sessionStorage.getItem('erglon.heal'))return;sessionStorage.setItem('erglon.heal','1')}catch(e){return}` +
  `fetch('/api/sync.php',{cache:'no-store'}).then(function(){l.reload()},function(){})}` +
  `addEventListener('error',function(e){var t=e.target;if(t&&t!==window&&(t.tagName==='SCRIPT'||t.tagName==='LINK')&&/\\/assets\\//.test(t.src||t.href||''))heal()},true);` +
  `var raw=l.pathname,p=raw;try{p=decodeURIComponent(raw)}catch(e){}` +
  `p=p.replace(/\\/{2,}/g,'/').replace(/\\/index\\.html?$/i,'/');` +
  `var file=/\\.[a-z0-9]{2,5}$/i.test(p);if(!file&&p.slice(-1)!=='/'){p+='/'}` +
  `var M=${JSON.stringify(guardMap)};if(M[p]){l.replace(M[p]+l.search+l.hash);return}` +
  `if(!file&&raw.slice(-1)!=='/'&&!/\\/index\\.html?$/i.test(raw)){l.replace(raw+'/'+l.search+l.hash);return}` +
  `if(p===d.getAttribute('data-path'))return;` +
  `var m=/^\\/(fr|de|uk|it|es|bg)(\\/.*)$/.exec(p),lang=m?m[1]:'',rest=m?m[2]:p;` +
  // A product, or a post (one slug-shaped name the site doesn't use itself): the app renders it from the API.
  // indexOf on a list, not an object lookup, so a name such as 'constructor' is safe.
  `var s=/^\\/(${SLUG})\\/$/.exec(rest),R=${reservedList};` +
  `if(/^\\/product\\/[a-z0-9][a-z0-9-]{0,80}\\/$/.test(rest)||(s&&R.indexOf(s[1])<0)){d.classList.add('is-fallback');d.setAttribute('data-render','fallback');return}` +
  `l.replace((lang?'/'+lang:'')+'/404/')})();`;
// Every template carries the guard, and PHP fills templates with strtr: a token, a slot or '/x-template/' inside the
// guard would be replaced too, and the page's CSP hash would no longer match it. The guard holds no 'x-template' at
// all (see reservedList).
for (const bad of ['x-template', '%%', '<!--slot:']) if (guard.includes(bad)) throw new Error(`prerender: the guard holds "${bad}"`);
const guardHash = createHash('sha256').update(guard, 'utf8').digest('base64');
const guardTag = `<script>${guard}</script>`;
const csp = [
  "default-src 'self'",
  `script-src 'self' 'sha256-${guardHash}'`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  'frame-src https://www.youtube-nocookie.com https://player.vimeo.com',
  "media-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');
const cspTag = `<meta http-equiv="Content-Security-Policy" content="${csp}">`;

// ---------- font preloads (display + text faces, the page's script) ----------
const assetFiles = readdirSync(join(DIST, 'assets'));
function fontFile(family, subset) {
  const re = new RegExp(`^${family}-${subset}-wght-normal-[\\w-]+\\.woff2$`);
  const f = assetFiles.find((n) => re.test(n));
  if (!f) throw new Error(`font file for ${family} ${subset} not found in dist/assets`);
  return `/assets/${f}`;
}
function preloads(lang) {
  const subset = lang === 'uk' || lang === 'bg' ? 'cyrillic' : 'latin';
  return ['sofia-sans-condensed', 'sofia-sans']
    .map((fam) => `<link rel="preload" href="${fontFile(fam, subset)}" as="font" type="font/woff2" crossorigin>`)
    .join('\n    ');
}

// ---------- the page's main picture, requested first ----------
/**
 * A page's main picture (an <img fetchpriority="high"> inside a <picture>: the home page's core, About's banner) is
 * preloaded ahead of the fonts and scripts. React preloads such an <img> itself only when it stands alone (product
 * pages). Otherwise the browser finds the picture deep in the body and asks for it after the fonts, scripts
 * and stylesheet. Arriving last, it can miss the browser's first layout and be painted a frame after the text: on a
 * phone, Lighthouse then counts every byte loaded before that frame (the Bulgarian home page scored 91 instead of
 * 100). The link names what the browser picks from the <picture>: its <source> (AVIF) if the browser shows that
 * type, with the same sizes.
 */
function picturePreload(html) {
  const m = /<picture>((?:(?!<\/picture>)[\s\S])*?)<img\b([^>]*\bfetchPriority="high"[^>]*)>/.exec(html);
  if (!m) return '';
  const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
  const sources = m[1].match(/<source\b[^>]*>/g) ?? [];
  // One source, without media: the browser's choice is then the source if it knows the type, else the <img>.
  if (sources.length > 1 || (sources[0] && attr(sources[0], 'media'))) throw new Error('prerender: the main picture has art-directed sources; preload them by media');
  const from = sources[0] ?? m[2];
  const srcset = attr(from, 'srcSet');
  const type = sources[0] && attr(sources[0], 'type');
  const link = ['<link rel="preload" as="image"'];
  if (type) link.push(`type="${type}"`);
  if (srcset) link.push(`imagesrcset="${srcset}"`, `imagesizes="${attr(from, 'sizes') ?? '100vw'}"`);
  else link.push(`href="${attr(m[2], 'src')}"`);
  return `${link.join(' ')} fetchpriority="high">`;
}

function fill({ lang, path, renderMode, head, html, data = '' }) {
  return TEMPLATE.replace('%%LANG%%', lang)
    .replace('%%PATH%%', path)
    .replace('%%RENDER%%', renderMode)
    .replace('<!--app-guard-->', () => guardTag)
    .replace('<!--app-csp-->', () => cspTag)
    .replace('<!--app-preload-->', [picturePreload(html), preloads(lang)].filter(Boolean).join('\n    '))
    .replace('<!--app-head-->', () => head)
    .replace('<!--app-html-->', () => html)
    .replace('<!--app-data-->', () => data);
}

function out(path, content) {
  const rel = path.replace(/^\//, '');
  const file = rel.endsWith('/') || rel === '' ? join(DIST, rel, 'index.html') : join(DIST, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

const localize = (rest, lang) => (lang === 'en' ? rest : `/${lang}${rest}`);
const written = [];
const sitemapEntries = [];

// ---------- static pages ----------
for (const route of ROUTES) {
  if (route.dev) continue;
  // Published routes with a parameter (/product/:slug/, /:post/): PHP writes every page; the build makes their templates.
  if (route.render === 'published' && route.pattern.includes(':')) continue;
  for (const lang of route.langs) {
    const url = localize(route.pattern, lang);
    // Published lists (/products/, /news/): a default page in replace mode, which loads the list from the API until
    // PHP publishes the real one.
    const r = await render(url, route.render === 'published' ? { data: null } : {});
    out(url, fill({ lang: r.lang, path: r.path, renderMode: r.render, head: r.head, html: r.html }));
    written.push(url);
  }
  if (route.sitemap) sitemapEntries.push({ route, rest: route.pattern });
}

// ---------- publisher templates ----------
// Four kinds in every language. Published pages hydrate: PHP fills a template's %%TOKENS%% and <!--slot:…--> markers
// with exactly what React renders from the page data. A slot that PHP fills with HTML the app reads back
// (post blocks, the news list) must be the only content of its wrapper.
const TPL_DIR = join(DIST, 'private/templates');
mkdirSync(TPL_DIR, { recursive: true });
const TEMPLATE_KINDS = [
  { kind: 'product', rest: '/product/x-template/', file: 'product', slots: ['actions', 'details'], tokens: [] },
  { kind: 'catalog', rest: '/products/', file: 'products', slots: ['catalog'], tokens: [] },
  { kind: 'post', rest: '/x-template/', file: 'post', slots: ['note', 'cover', 'body', 'files'], tokens: ['%%TITLE%%', '%%DATE_ISO%%', '%%DATE%%', '%%TEXT_LANG%%', '/x-template/'] },
  { kind: 'news', rest: '/news/', file: 'news', slots: ['news'], tokens: [] },
];
const READ_BACK = { note: 'data-post-note', cover: 'data-post-cover', body: 'data-post-body', files: 'data-post-files', news: 'data-news' };
let templateCount = 0;
for (const lang of LANGS) {
  for (const t of TEMPLATE_KINDS) {
    const name = `${t.file}.${lang}`;
    // /x-template/ is reserved, so it is a post address only in template mode.
    const r = await render(localize(t.rest, lang), { data: templateData(t.kind, lang), template: t.kind === 'post' });
    const page = fill({ lang, path: '%%PAGE_PATH%%', renderMode: 'hydrate', head: r.head, html: r.html, data: '<!--slot:data-->' });
    for (const slot of ['head', 'data', ...t.slots]) if (!page.includes(`<!--slot:${slot}-->`)) throw new Error(`template ${name} lacks <!--slot:${slot}-->`);
    for (const tok of ['data-path="%%PAGE_PATH%%"', ...t.tokens]) if (!page.includes(tok)) throw new Error(`template ${name} lacks ${tok}`);
    for (const slot of t.slots.filter((x) => READ_BACK[x])) {
      if (!new RegExp(`<div\\b[^>]*\\s${READ_BACK[slot]}=""[^>]*><!--slot:${slot}--></div>`).test(page)) throw new Error(`template ${name}: <!--slot:${slot}--> must be all of a div[${READ_BACK[slot]}]`);
    }
    if (t.kind === 'post') {
      // PHP turns '/x-template/' into '/<slug>/' (the language links); a bare 'x-template' anywhere else would reach the
      // page. (The guard names it among the reserved names with an escaped hyphen: checked on its own above.)
      if (page.split('x-template').length !== page.split('/x-template/').length) throw new Error(`template ${name}: 'x-template' outside '/x-template/'`);
      // The cover is a slot: PHP writes the picture, and its preload into the head slot.
      if (/<img\b|<link rel="preload" as="image"/.test(page)) throw new Error(`template ${name} has a picture or a picture preload of its own`);
    }
    writeFileSync(join(TPL_DIR, `${name}.html`), page);
    templateCount++;
  }
}

// ---------- redirect stubs ----------
function stub(from, to) {
  const abs = SITE + to;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url=${to}">
<link rel="canonical" href="${abs}">
<title>Moved | ERGLON</title>
<style>body{background:#05080d;color:#c9d3e0;font:17px/1.6 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0}a{color:#8fb3ff}</style>
</head>
<body>
<p>This page has moved: <a href="${to}">${abs}</a></p>
</body>
</html>
`;
}
for (const [from, to] of Object.entries(redirects.stubs)) {
  if (existsSync(join(DIST, from.replace(/^\//, ''), 'index.html'))) throw new Error(`stub ${from} would overwrite a page`);
  out(from, stub(from, to));
}

// ---------- PHP strings (publisher and mailer) ----------
// php.json, the few client strings PHP prints, and how PHP writes dates and file sizes in the language (the format
// block: scripts/lib/php-format.mjs). The build adds those keys itself, so php.json must not define them.
const I18N_DIR = join(DIST, 'private/i18n');
mkdirSync(I18N_DIR, { recursive: true });
for (const lang of LANGS) {
  const s = await stringsFor(lang);
  for (const k of ['seo', 'nav', 'actions', 'format']) if (k in s.php) throw new Error(`src/i18n/${lang}/php.json must not define "${k}"`);
  const php = {
    ...s.php,
    seo: { product: s.seo.product, products: s.seo.products, news: s.seo.news, post: s.seo.post, siteName: s.seo.siteName },
    nav: { home: s.common.nav.home, products: s.common.nav.products, news: s.common.nav.news },
    actions: { download: s.common.actions.download },
    format: phpFormat(lang),
  };
  writeFileSync(join(I18N_DIR, `${lang}.json`), JSON.stringify(php, null, 1) + '\n');
}

// ---------- sitemaps ----------
const xmlEsc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const urls = [];
for (const { route, rest } of sitemapEntries) {
  const legal = route.id === 'terms' || route.id === 'privacy';
  const langs = legal ? ['en'] : route.langs;
  for (const lang of langs) {
    const loc = SITE + localize(rest, lang);
    const alts = route.langs.length > 1 && !legal
      ? route.langs.map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${xmlEsc(SITE + localize(rest, l))}"/>`).concat(`    <xhtml:link rel="alternate" hreflang="x-default" href="${xmlEsc(SITE + rest)}"/>`)
      : [];
    urls.push(`  <url>\n    <loc>${xmlEsc(loc)}</loc>\n    <lastmod>${BUILD_DATE}</lastmod>\n${alts.join('\n')}${alts.length ? '\n' : ''}  </url>`);
  }
}
writeFileSync(join(DIST, 'sitemap-pages.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`);
// Empty until the publisher fills them with the products and the posts.
const emptyUrlset = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n</urlset>\n`;
writeFileSync(join(DIST, 'sitemap-products.xml'), emptyUrlset);
writeFileSync(join(DIST, 'sitemap-news.xml'), emptyUrlset);

// ---------- tidy ----------
rmSync(join(DIST, '.vite'), { recursive: true, force: true });
writeFileSync(join(ROOT, '.ssr/prerender.json'), JSON.stringify({ guardHash, pages: written, stubs: Object.keys(redirects.stubs) }, null, 1));
console.log(`prerender: ${written.length} pages, ${templateCount} templates, ${Object.keys(redirects.stubs).length} stubs, ${urls.length} sitemap URLs`);
