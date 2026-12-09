// npm run check:htaccess: the real public/.htaccess under Apache, the way the host runs it.
// A php:8.1-apache container (erglon-apache; rewrite and headers on, AllowOverride All) serves a throwaway copy of
// dist/ in .htaccess-check/ (world-writable, since Apache's www-data reaches it only as "other"), on
// 127.0.0.1:${APACHE_PORT:-4534}. Afterwards the copy is removed by a container running as root, because files that
// www-data wrote belong to an id this account can't delete.
// The catalogue and news pages are written by the PHP publisher, so this starts the preview if it isn't running on
// this build, and copies dist/ once they are there.
import { cpSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, HARNESS_IMAGE, sh, stopContainer, waitFor, hasDist, ensureHarnessImage } from './lib/docker.mjs';
import { NEWS_SLUGS, ensurePublished, walk } from './lib/site.mjs';

const NAME = 'erglon-apache';
const IMAGE = 'php:8.1-apache';
const PORT = Number(process.env.APACHE_PORT || 4534);
const BASE = `http://127.0.0.1:${PORT}`;
const COPY = join(ROOT, '.htaccess-check');
// A seed post: a Bulgarian original (/bg/covid-19/), translated, so a page in every language.
const POST = 'covid-19';
// Word documents among the posts' attachments: Apache's own types for them (public/.htaccess names none).
const WORD = { doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };

/** The smallest seed attachment with this extension (content/news/<slug>.json), to fetch through Apache. */
function smallestAttachment(ext) {
  const all = NEWS_SLUGS.flatMap((slug) => JSON.parse(readFileSync(join(ROOT, 'content/news', `${slug}.json`), 'utf8')).attachments ?? []);
  const found = all.filter((a) => a.href.endsWith(`.${ext}`)).sort((a, b) => a.bytes - b.bytes)[0];
  if (!found) throw new Error(`no .${ext} among the posts' attachments`);
  return found;
}

if (!hasDist()) {
  console.error('check:htaccess: no dist/: run npm run build first');
  process.exit(1);
}
await ensurePublished();
ensureHarnessImage();

function removeCopy() {
  if (!existsSync(COPY)) return;
  spawnSync('docker', ['run', '--rm', '--entrypoint', 'rm', '-v', `${ROOT}:/w`, HARNESS_IMAGE, '-rf', '/w/.htaccess-check'], { stdio: 'inherit' });
}

stopContainer(NAME);
removeCopy();
cpSync(join(ROOT, 'dist'), COPY, { recursive: true, filter: (src) => !src.includes('/dist/uploads') });
sh('chmod', ['-R', 'a+rwX', COPY]);

const setup = [
  'a2enmod -q rewrite headers >/dev/null',
  // AllowOverride All for the document root, as on the host.
  'perl -0pi -e "s#(<Directory /var/www/>.*?AllowOverride) None#\\$1 All#s" /etc/apache2/apache2.conf',
  'exec apache2-foreground',
].join(' && ');
sh('docker', ['run', '-d', '--name', NAME, '-p', `127.0.0.1:${PORT}:80`, '-v', `${COPY}:/var/www/html`, IMAGE, 'sh', '-c', setup], { quiet: true });

const results = [];
let failed = 0;
function expect(what, ok, detail = '') {
  results.push(`${ok ? '  ok  ' : '  FAIL'} ${what}${!ok && detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
}
async function get(path, opts = {}) {
  const r = await fetch(BASE + path, { redirect: 'manual', ...opts });
  const body = opts.method === 'HEAD' ? '' : await r.text();
  return { status: r.status, headers: r.headers, body };
}

try {
  await waitFor(`${BASE}/robots.txt`, { tries: 60 });
  const conf = spawnSync('docker', ['exec', NAME, 'sh', '-c', "grep -A4 '<Directory /var/www/>' /etc/apache2/apache2.conf"], { encoding: 'utf8' }).stdout;
  expect('Apache allows .htaccess overrides', /AllowOverride All/.test(conf), conf.replace(/\s+/g, ' '));

  const rootIndex = readFileSync(join(COPY, 'index.html'), 'utf8');
  const jsFile = walk(join(COPY, 'assets')).find((f) => /^main-[\w-]+\.js$/.test(f));
  const catalogImg = walk(join(COPY, 'assets/catalog')).find((f) => f.endsWith('.webp'));

  // Pages, headers, caching.
  let r = await get('/');
  expect('/ → 200 HTML', r.status === 200 && /text\/html/.test(r.headers.get('content-type')), `${r.status} ${r.headers.get('content-type')}`);
  expect('HTML is sent as UTF-8', /charset=utf-8/i.test(r.headers.get('content-type') ?? ''), r.headers.get('content-type'));
  expect('HTML: Cache-Control no-cache', r.headers.get('cache-control') === 'no-cache', r.headers.get('cache-control'));
  expect('X-Content-Type-Options: nosniff', r.headers.get('x-content-type-options') === 'nosniff', r.headers.get('x-content-type-options'));
  expect('Referrer-Policy: strict-origin-when-cross-origin', r.headers.get('referrer-policy') === 'strict-origin-when-cross-origin', r.headers.get('referrer-policy'));
  r = await get(`/assets/${jsFile}`);
  expect('/assets/*.js → a year, immutable', r.status === 200 && r.headers.get('cache-control') === 'public, max-age=31536000, immutable', `${r.status} ${r.headers.get('cache-control')}`);
  expect('JavaScript has a JavaScript type', /javascript/.test(r.headers.get('content-type') ?? ''), r.headers.get('content-type'));
  r = await get(`/assets/catalog/${catalogImg}`);
  expect('/assets/catalog/* images → a year, immutable', r.status === 200 && r.headers.get('cache-control') === 'public, max-age=31536000, immutable', `${r.status} ${r.headers.get('cache-control')}`);
  r = await get('/og/default-en.jpg');
  expect('/og/*.jpg → 200, not marked immutable', r.status === 200 && !/immutable/.test(r.headers.get('cache-control') ?? ''), `${r.status} ${r.headers.get('cache-control')}`);
  r = await get('/de/about-us/');
  expect('/de/about-us/ → its own page', r.status === 200 && r.body.includes('data-path="/de/about-us/"'), String(r.status));
  r = await get('/de/about-us');
  expect('/de/about-us → 301 to the address with a slash', r.status === 301 && /\/de\/about-us\/$/.test(r.headers.get('location') ?? ''), `${r.status} ${r.headers.get('location')}`);
  for (const p of ['/robots.txt', '/sitemap.xml', '/sitemap-pages.xml', '/sitemap-products.xml', '/sitemap-news.xml', '/site.webmanifest', '/favicon.ico', '/404/']) {
    r = await get(p);
    expect(`${p} → 200`, r.status === 200, String(r.status));
  }

  // A post, as the publisher wrote it: the original and a translation are pages of their own.
  for (const p of [`/${POST}/`, `/bg/${POST}/`]) {
    r = await get(p);
    expect(`${p} (a post) → its own page`, r.status === 200 && r.body.includes(`data-path="${p}"`), String(r.status));
  }
  r = await get(`/de/${POST}`);
  expect(`/de/${POST} → 301 to the address with a slash`, r.status === 301 && new RegExp(`/de/${POST}/$`).test(r.headers.get('location') ?? ''), `${r.status} ${r.headers.get('location')}`);

  // Deep links and unknown addresses: the app's shell, whose guard decides (fallback product or post, old address,
  // /404/).
  for (const p of ['/product/not-published-yet/', '/fr/product/not-published-yet/', '/no-such-page/', '/fr/no-such-post/', '/no/such/deep/address']) {
    r = await get(p);
    expect(`${p} → 200, the shell`, r.status === 200 && r.body === rootIndex, String(r.status));
  }
  // An old address with a stub of its own is served as such.
  r = await get('/shop/');
  expect('/shop/ (an old address) → its redirect stub', r.status === 200 && /http-equiv="refresh"/.test(r.body), String(r.status));

  // The posts' documents: Word files with their own types (a .doc, a .docx), and nosniff.
  for (const [ext, type] of Object.entries(WORD)) {
    const a = smallestAttachment(ext);
    r = await get(a.href, { method: 'HEAD' });
    const got = (r.headers.get('content-type') ?? '').split(';')[0].trim();
    expect(`${a.href} → 200, ${type}, nosniff`, r.status === 200 && got === type && r.headers.get('x-content-type-options') === 'nosniff', `${r.status} ${got} ${r.headers.get('x-content-type-options')}`);
  }

  // Private files, PHP, directories.
  const templates = ['product', 'post', 'news'].map((t) => `/private/templates/${t}.en.html`);
  for (const p of ['/private/', '/private/config.php', '/private/lib/Db.php', '/private/lib/core.php', '/private/state/', '/private/build.json', ...templates]) {
    r = await get(p);
    expect(`${p} → 403`, r.status === 403, String(r.status));
  }
  r = await get('/api/nope.php');
  expect('/api/nope.php → 404', r.status === 404, String(r.status));
  r = await get('/api/health.php');
  expect('/api/health.php runs as PHP (JSON, never the source)', /application\/json/.test(r.headers.get('content-type') ?? '') && !r.body.includes('<?php') && 'ok' in JSON.parse(r.body), `${r.status} ${r.headers.get('content-type')}`);
  r = await get('/assets/');
  expect('/assets/ (a folder) → 403, no listing', r.status === 403, String(r.status));
} catch (e) {
  expect('the checks ran', false, e.message);
} finally {
  console.log(`check:htaccess against Apache (${IMAGE}) on ${BASE}`);
  console.log(results.join('\n'));
  if (!process.argv.includes('--keep')) {
    stopContainer(NAME);
    removeCopy();
  }
}
console.log(failed ? `check:htaccess: ${failed} failure(s)` : `check:htaccess: ok (${results.length} checks)`);
process.exit(failed ? 1 : 0);
