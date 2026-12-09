// npm run check:links: every internal link and asset in every page resolves to a file in dist/, and
// every page's language switcher offers all seven languages at addresses that exist (on a post, the same post).
//   Pages: links (href), images (src, srcset, poster), forms (action), the head (canonical, alternates, icons,
//          preloads, og:image), JSON-LD and embedded page data (every string in them that is a site address, or a
//          srcset of them), and #fragments (the id must exist).
//   Also: url() in the CSS, the sitemaps, their index (it lists exactly the sitemaps in dist/), robots.txt, the web
//   manifest.
// Internal links must end in "/" (or name a file): a link without it costs every visitor a redirect.
// The catalogue and news pages are written by the PHP publisher, so this starts the preview if it isn't running on
// this build.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { DIST, LANGS, decode, ensurePublished, localize, postOf, walk } from './lib/site.mjs';
import { ROOT } from './lib/docker.mjs';

const ORIGIN = 'https://erglon.com';
// A JSON string that is a site address: the site's own origin, or a path from the root ("/…", never "//…").
const SITE_ADDRESS = /^(https:\/\/erglon\.com)?\/(?!\/)[A-Za-z0-9._~%\-/#?=&]*$/;
const problems = [];
const problem = (file, msg) => problems.push(`${file}: ${msg}`);
const idCache = new Map();

await ensurePublished();
const files = walk(DIST).filter((f) => !f.startsWith('uploads/'));
const htmlFiles = files.filter((f) => f.endsWith('.html') && !f.startsWith('private/'));

/** The ids (and names) in a page, for #fragment links. */
function idsOf(rel) {
  if (!idCache.has(rel)) {
    const html = readFileSync(join(DIST, rel), 'utf8');
    idCache.set(rel, new Set([...html.matchAll(/\s(?:id|name)="([^"]+)"/g)].map((m) => decode(m[1]))));
  }
  return idCache.get(rel);
}

/**
 * Check one address found in `from` (a file in dist/). `base` is the directory relative addresses resolve against.
 * Returns nothing; records problems.
 */
function check(from, raw, base = '/') {
  let url = decode(raw.trim());
  if (!url || /^(mailto:|tel:|data:|blob:|sms:)/i.test(url)) return;
  if (/^javascript:/i.test(url)) return problem(from, `javascript: link "${url}"`);
  if (url.startsWith(ORIGIN + '/') || url === ORIGIN) url = url.slice(ORIGIN.length) || '/';
  else if (/^(https?:)?\/\//i.test(url)) return; // another site
  let hash = '';
  const h = url.indexOf('#');
  if (h >= 0) {
    hash = url.slice(h + 1);
    url = url.slice(0, h);
  }
  url = url.replace(/\?.*$/, '');
  if (url === '') {
    // A link to a place in the same page.
    if (hash && !idsOf(from).has(hash)) problem(from, `#${hash} has no target in the page`);
    return;
  }
  let path = url.startsWith('/') ? url : posix.join(base, url);
  try {
    path = decodeURIComponent(path);
  } catch {
    return problem(from, `bad address "${raw}"`);
  }
  if (path.startsWith('/uploads/')) {
    if (!existsSync(join(ROOT, '.preview-uploads', path.slice('/uploads/'.length)))) problem(from, `missing upload ${path}`);
    return;
  }
  let target;
  if (path.endsWith('/')) target = path.slice(1) + 'index.html';
  else {
    const p = join(DIST, path);
    if (existsSync(p) && statSync(p).isFile()) target = path.slice(1);
    else if (existsSync(join(p, 'index.html'))) return problem(from, `"${raw}" lacks its trailing slash (a redirect for every visitor)`);
    else return problem(from, `broken: ${raw}`);
  }
  if (!existsSync(join(DIST, target))) return problem(from, `broken: ${raw}`);
  if (hash && target.endsWith('.html') && !idsOf(target).has(hash)) problem(from, `${raw}: no #${hash} in /${target.replace(/index\.html$/, '')}`);
}

let links = 0;
const counted = (fn) => (...a) => {
  links++;
  fn(...a);
};
const c = counted(check);

/** Every string in a parsed JSON value, with the key it is under (an array's items keep the array's key). */
function jsonStrings(v, key = '', out = []) {
  if (typeof v === 'string') out.push([key, v]);
  else if (Array.isArray(v)) for (const x of v) jsonStrings(x, key, out);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) jsonStrings(x, k, out);
  return out;
}

/** The addresses in a srcset of site addresses ("/a.480.webp 480w, /a.960.webp 960w"); null for any other string. */
function srcsetAddresses(v) {
  const urls = v.split(',').map((part) => /^\s*(\S+)\s+\d+(?:\.\d+)?[wx]\s*$/.exec(part)?.[1]);
  return urls.every((u) => u && SITE_ADDRESS.test(u)) ? urls : null;
}

for (const rel of htmlFiles) {
  const html = readFileSync(join(DIST, rel), 'utf8');
  const base = '/' + posix.dirname(rel) + '/';
  // Attributes. (React writes srcSet and hrefLang; HTML attribute names ignore case.)
  for (const m of html.matchAll(/\s(href|src|poster|action|data-src)="([^"]*)"/gi)) c(rel, m[2], base);
  for (const m of html.matchAll(/\ssrcset="([^"]*)"/gi)) for (const part of m[1].split(',')) c(rel, part.trim().split(/\s+/)[0], base);
  for (const m of html.matchAll(/<meta\s+(?:property|name)="(?:og:image|og:url|twitter:image)"\s+content="([^"]*)"/g)) c(rel, m[1], base);
  for (const m of html.matchAll(/<meta\s+http-equiv="refresh"\s+content="\d+;\s*url=([^"]*)"/gi)) c(rel, m[1], base);
  // JSON (JSON-LD, embedded page data): every string that is a site address (a post's address, the original a
  // translation is of, a picture), or a srcset of them.
  for (const s of html.matchAll(/<script\b[^>]*type="application\/(?:ld\+)?json"[^>]*>([\s\S]*?)<\/script>/g)) {
    let data;
    try {
      data = JSON.parse(s[1]);
    } catch (e) {
      problem(rel, `a JSON script that doesn't parse: ${e.message}`);
      continue;
    }
    for (const [key, v] of jsonStrings(data)) {
      // An @id names a thing ("https://erglon.com/#organization"): its page must exist; its #part is no anchor.
      if (SITE_ADDRESS.test(v)) c(rel, key === '@id' ? v.replace(/#.*$/, '') : v, base);
      else for (const u of srcsetAddresses(v) ?? []) c(rel, u, base);
    }
  }
  // The language switcher: all seven languages, each to a page that exists. A post has a page in every language,
  // and its switcher leads to those.
  if (!/http-equiv="refresh"/.test(html) && !rel.startsWith('admin/')) {
    const sw = /<div class="lang"[\s\S]*?<\/ul>/.exec(html);
    if (!sw) problem(rel, 'no language switcher');
    else {
      const offered = [...sw[0].matchAll(/<a href="([^"]*)" hrefLang="([a-z]+)"/gi)];
      const got = offered.map((m) => m[2]);
      if (got.join() !== LANGS.join()) problem(rel, `switcher offers ${got.join(', ') || 'nothing'}`);
      const post = postOf(rel);
      const want = post && LANGS.map((l) => localize(`/${post}/`, l));
      const hrefs = offered.map((m) => decode(m[1]));
      if (want && hrefs.join() !== want.join()) problem(rel, `switcher leads to ${hrefs.join(', ')}, not to this post in every language`);
    }
  }
}

// CSS: url() relative to the stylesheet.
for (const rel of files.filter((f) => f.endsWith('.css'))) {
  // (data: URLs first: an inline SVG has url() references of its own.)
  const css = readFileSync(join(DIST, rel), 'utf8').replace(/url\(\s*(["'])data:[\s\S]*?\1\s*\)|url\(\s*data:[^)]*\)/g, '');
  for (const m of css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)) c(rel, m[2], '/' + posix.dirname(rel) + '/');
}

// Sitemaps, robots.txt, the manifest.
for (const rel of files.filter((f) => /^sitemap.*\.xml$/.test(f))) {
  const xml = readFileSync(join(DIST, rel), 'utf8');
  for (const m of xml.matchAll(/<loc>([^<]*)<\/loc>|\shref="([^"]*)"/g)) {
    const u = m[1] ?? m[2];
    if (!u.startsWith(ORIGIN + '/')) problem(rel, `not an absolute site address: ${u}`);
    c(rel, u);
  }
}
// The index lists every sitemap in dist/ (pages, products, news) once, and nothing else.
{
  const listed = [...readFileSync(join(DIST, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1].trim().replace(`${ORIGIN}/`, '')).sort();
  const present = files.filter((f) => /^sitemap-[^/]+\.xml$/.test(f)).sort();
  if (listed.join() !== present.join()) problem('sitemap.xml', `lists ${listed.join(', ') || 'nothing'}, but dist/ has ${present.join(', ') || 'none'}`);
}
for (const m of readFileSync(join(DIST, 'robots.txt'), 'utf8').matchAll(/^Sitemap:\s*(\S+)/gim)) c('robots.txt', m[1]);
for (const icon of JSON.parse(readFileSync(join(DIST, 'site.webmanifest'), 'utf8')).icons) c('site.webmanifest', icon.src);

if (problems.length) {
  const uniq = [...new Set(problems)];
  console.error(`check:links: ${uniq.length} problem(s)`);
  for (const p of uniq.slice(0, 80)) console.error('  ' + p);
  if (uniq.length > 80) console.error(`  … and ${uniq.length - 80} more`);
  process.exit(1);
}
console.log(`check:links: ${links} addresses in ${htmlFiles.length} pages, the CSS, the sitemaps and the manifest: all resolve`);
