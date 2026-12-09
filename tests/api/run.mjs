// npm run check:api: the PHP back end against `npm run preview` (127.0.0.1:${PORT:-4530}).
// It resets the local database to the seed first, so run it only against this project's own containers.
//   node tests/api/run.mjs [--skip-db-stop] [--keep]
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  BASE, Client, DIST, PORT, ROOT, UPLOADS, clearRateLimits, docker, fetchDrained, resetSite, eq, exists, lastMail, listFiles, mailCount, ok, read, resetDatabase, resetMail, section, sql,
  sqlNum, sqlVal, summary, waitFor,
} from './lib.mjs';

const skipDbStop = process.argv.includes('--skip-db-stop');
const keep = process.argv.includes('--keep');
const LANGS = ['en', 'fr', 'de', 'uk', 'it', 'es', 'bg'];
const pre = (l) => (l === 'en' ? '' : `${l}/`);
const RUN = Date.now().toString(36).slice(-5);
const PAGE_RE = /^(?:(?:fr|de|uk|it|es|bg)\/)?(?:product\/[a-z0-9][a-z0-9-]{0,80}\/|products\/)index\.html$|^sitemap-products\.xml$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function preflight() {
  const r = await fetchDrained(`${BASE}/api/health.php`).catch(() => null);
  if (!r) {
    console.error(`check:api: nothing answers on ${BASE}. Start it with: npm run preview`);
    process.exit(2);
  }
  resetDatabase();
  clearRateLimits();
  resetMail();
  rmSync(join(DIST, 'private/state/setup-token.txt'), { force: true });
  console.log(`check:api against ${BASE} (run ${RUN}); database reset to the seed`);
}

// ---------------------------------------------------------------------------------------------------------
async function privateFiles() {
  section('10. Private files and unknown endpoints');
  const c = new Client();
  for (const p of ['/private/config.php', '/private/lib/Db.php', '/private/state/', '/private/build.json']) eq((await c.get(p)).status, 403, `${p} → 403`);
  eq((await c.get('/api/nope.php')).status, 404, '/api/nope.php → 404');
}

// ---------------------------------------------------------------------------------------------------------
async function health() {
  section('1. health.php');
  const r = await new Client().get('/api/health.php');
  eq(r.status, 200, 'answers 200');
  eq(Object.keys(r.data ?? {}).sort(), ['db', 'ok', 'php'], 'exactly ok, php, db');
  ok(r.data?.ok === true && r.data?.db === true && /^8\.1\./.test(r.data?.php ?? ''), 'ok and db are true, PHP 8.1', JSON.stringify(r.data));
}

// ---------------------------------------------------------------------------------------------------------
const PRODUCT = 'truvision-640-pro';
function validForm(form, docId) {
  const base = { name: 'Ana Test', email: 'ana.test@example.com', consent: '1', _elapsed: '5000', lang: 'en', page: '/contact-us/' };
  return {
    inquiry: { ...base, form, company: 'Test Systems', topic: 'product-info', message: 'We would like details about the 640 core.' },
    support: { ...base, form, phone: '+359 888 123 456', topic: 'engineering-support', message: 'Integration question.' },
    contact: { ...base, form, topic: 'engineering', message: 'Please call me about a project.' },
    quote: { ...base, form, company: 'Test Systems', product: PRODUCT, message: 'Quote for 50 units, please.' },
    docs: { ...base, form, company: 'Test Systems', country: 'Bulgaria', product: PRODUCT, document: String(docId) },
    ceo: { ...base, form, interests: ['thermal-imaging', 'custom-engineering'], message: 'Hello.' },
  }[form];
}
const REQUIRED = {
  inquiry: ['name', 'email', 'consent', 'company', 'topic', 'message'],
  support: ['name', 'email', 'consent'],
  contact: ['name', 'email', 'consent', 'topic', 'message'],
  quote: ['name', 'email', 'consent', 'product', 'message'],
  docs: ['name', 'email', 'consent', 'company', 'country', 'product', 'document'],
  ceo: ['name', 'email', 'consent'],
};
function asForm(fields) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) f.append(Array.isArray(v) ? `${k}[]` : k, x);
  return f;
}
function asUrlencoded(fields) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) p.append(Array.isArray(v) ? `${k}[]` : k, x);
  return p.toString();
}

async function enquiries() {
  section('2. enquiry.php');
  const c = new Client();
  const docId = sqlNum(`SELECT d.id FROM product_documents d JOIN products p ON p.id = d.product_id WHERE p.slug = '${PRODUCT}' ORDER BY d.id LIMIT 1`);
  ok(docId > 0, `a document of ${PRODUCT} exists for the docs form`);
  const g = await c.get('/api/enquiry.php');
  ok(g.status === 405 && /POST/.test(g.headers.get('allow') ?? ''), 'GET → 405 with Allow: POST');

  for (const form of Object.keys(REQUIRED)) {
    clearRateLimits();
    for (const enc of ['json', 'urlencoded', 'multipart']) {
      const fields = validForm(form, docId);
      const rows = sqlNum('SELECT COUNT(*) FROM enquiries');
      const mails = mailCount();
      const opts =
        enc === 'json' ? { json: fields } : enc === 'urlencoded' ? { body: asUrlencoded(fields), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } } : { form: asForm(fields) };
      const r = await c.req('POST', '/api/enquiry.php', opts);
      const good = ok(r.status === 200 && r.data?.ok === true, `${form} as ${enc} → 200`, `${r.status} ${r.text}`);
      if (!good) continue;
      eq(sqlNum('SELECT COUNT(*) FROM enquiries') - rows, 1, `${form} as ${enc}: one row stored`);
      eq(mailCount() - mails, 1, `${form} as ${enc}: one mail captured`);
      if (enc === 'json') {
        const m = lastMail();
        eq(m.headers.to, 'test@example.com', `${form}: To is config mail.to`);
        ok(/<website@erglon\.com>$/.test(m.headers.from ?? ''), `${form}: From is the site address`, m.headers.from);
        ok((m.headers['reply-to'] ?? '').includes('<ana.test@example.com>'), `${form}: Reply-To is the visitor`, m.headers['reply-to']);
        ok(/^\[Erglon\] /.test(m.headers.subject ?? ''), `${form}: subject starts "[Erglon] "`, m.headers.subject);
        if (form === 'ceo') ok(m.body.includes('Thermal Imaging Solutions'), 'ceo: interests are in the mail body', m.body.slice(0, 300));
        if (form === 'docs') ok(/Document/.test(m.body), 'docs: the requested document is named in the mail');
      }
      if (form === 'ceo' && enc === 'multipart') {
        const extra = sqlVal('SELECT extra FROM enquiries ORDER BY id DESC LIMIT 1');
        ok(extra.includes('custom-engineering'), 'ceo as multipart: both interests stored', extra);
      }
    }
    for (const field of REQUIRED[form]) {
      clearRateLimits();
      const fields = { ...validForm(form, docId) };
      delete fields[field];
      const r = await c.post('/api/enquiry.php', fields);
      ok(r.status === 422 && r.data?.errors?.[field], `${form} without ${field} → 422 on ${field}`, `${r.status} ${r.text}`);
    }
  }

  clearRateLimits();
  let rows = sqlNum('SELECT COUNT(*) FROM enquiries');
  let r = await c.post('/api/enquiry.php', { ...validForm('contact'), website: 'https://spam.example' });
  ok(r.status === 200 && r.data?.ok === true && sqlNum('SELECT COUNT(*) FROM enquiries') === rows, 'honeypot → 200 and nothing stored');
  r = await c.post('/api/enquiry.php', { ...validForm('contact'), _elapsed: '500' });
  ok(r.status === 422 && r.data?.errors?._form === 'too_fast', '_elapsed 500 → 422 too_fast', r.text);
  r = await c.post('/api/enquiry.php', { ...validForm('contact'), name: 'Eve\r\nBcc: victim@example.com' });
  ok(r.status === 422 && r.data?.errors?.name, 'header-injection name → 422 on name', r.text);
  r = await c.post('/api/enquiry.php', { ...validForm('contact'), email: 'ana@example.com\r\nBcc: victim@example.com' });
  ok(r.status === 422 && r.data?.errors?.email, 'header-injection email → 422 on email', r.text);
  r = await c.post('/api/enquiry.php', validForm('contact'), { origin: 'https://evil.example' });
  eq(r.status, 403, 'foreign Origin → 403');
  r = await c.req('POST', '/api/enquiry.php', { json: { ...validForm('contact'), message: 'x'.repeat(70000) } });
  eq(r.status, 413, 'body over 64 KB → 413');

  clearRateLimits();
  rows = sqlNum('SELECT COUNT(*) FROM enquiries');
  let all200 = true;
  for (let i = 0; i < 8; i++) all200 = (await c.post('/api/enquiry.php', validForm('contact'))).status === 200 && all200;
  ok(all200, 'eight posts in a row → 200');
  r = await c.post('/api/enquiry.php', validForm('contact'));
  ok(r.status === 429 && r.headers.get('retry-after') === '900', 'the ninth within 15 minutes → 429 with Retry-After', `${r.status}`);
  eq(sqlNum('SELECT COUNT(*) FROM enquiries') - rows, 8, 'the refused post stored nothing');
  clearRateLimits();
}

// ---------------------------------------------------------------------------------------------------------
async function dryRun() {
  section("3. Deploy's dry run");
  const cfg = JSON.parse(readFileSync(join(ROOT, '.rebuildly.json'), 'utf8'));
  const form = cfg.forms[0];
  const c = new Client();
  const rows = sqlNum('SELECT COUNT(*) FROM enquiries');
  const mails = mailCount();
  const limits = sqlNum('SELECT COUNT(*) FROM rate_limits');
  const body = { ...form.fields, dry_run: true };
  // Deploy sends no Origin; the header and the query flag together mark the dry run.
  let r = await c.req('POST', `${form.path}?dry_run=1`, { json: body, origin: false, headers: { 'X-Rebuildly-Dry-Run': '1' } });
  eq([r.status, r.text], [200, '{"ok":true,"dry_run":true}'], 'exact answer {"ok":true,"dry_run":true}');
  eq(sqlNum('SELECT COUNT(*) FROM enquiries'), rows, 'no row');
  eq(mailCount(), mails, 'no mail');
  eq(sqlNum('SELECT COUNT(*) FROM rate_limits'), limits, 'no rate-limit counter');
  r = await c.req('POST', `${form.path}?dry_run=1`, { json: body, origin: false });
  ok(r.status !== 200 || r.data?.dry_run !== true, '?dry_run=1 without the header is a normal request', `${r.status} ${r.text}`);
  r = await c.req('POST', form.path, { json: body, origin: false, headers: { 'X-Rebuildly-Dry-Run': '1' } });
  ok(r.data?.dry_run !== true, 'the header without ?dry_run=1 is a normal request', `${r.status} ${r.text}`);
  clearRateLimits();
}

// ---------------------------------------------------------------------------------------------------------
async function publicApi() {
  section('4. catalog.php and product.php');
  const c = new Client();
  for (const l of LANGS) {
    const r = await c.get(`/api/catalog.php?lang=${l}`);
    const etag = r.headers.get('etag');
    ok(r.status === 200 && r.data?.kind === 'catalog' && r.data.categories?.length === 4 && r.data.html?.includes('pub-card'), `catalog ${l} → 200 with 4 categories and cards`);
    const again = await c.get(`/api/catalog.php?lang=${l}`, { headers: { 'If-None-Match': etag ?? '' } });
    eq(again.status, 304, `catalog ${l} with its ETag → 304`);
    const p = await c.get(`/api/product.php?slug=${PRODUCT}&lang=${l}`);
    ok(p.status === 200 && p.data?.product?.slug === PRODUCT && p.data.product.detailsHtml?.length > 100, `product ${l} → 200 with details`);
  }
  eq((await c.get('/api/catalog.php?lang=xx')).status, 400, 'catalog with a bad lang → 400');
  eq((await c.get(`/api/product.php?slug=${PRODUCT}&lang=xx`)).status, 400, 'product with a bad lang → 400');
  eq((await c.get('/api/product.php?slug=..%2Fetc&lang=en')).status, 400, 'product with a malformed slug → 400');
  eq((await c.get('/api/product.php?slug=no-such-product&lang=en')).status, 404, 'unknown product → 404');
  eq((await c.post('/api/catalog.php', {})).status, 405, 'POST to catalog.php → 405');
}

// ---------------------------------------------------------------------------------------------------------
const OWNER = { email: 'owner@example.com', password: 'correct horse battery staple', name: 'Olga Owner' };
const EDITOR = { email: 'editor@example.com', password: 'temporary-pass-1234', name: 'Ed Editor' };
const owner = new Client();
const editor = new Client();

async function adminAuth() {
  section('5. Admin: setup, sign-in, CSRF, roles, sessions');
  const anon = new Client();
  let r = await anon.get('/api/admin/session.php');
  ok(r.data?.setupRequired === true && r.data.user === null, 'fresh database: setup required');
  const tokenFile = join(DIST, 'private/state/setup-token.txt');
  ok(existsSync(tokenFile), 'the setup token file was created');
  const token = existsSync(tokenFile) ? readFileSync(tokenFile, 'utf8').trim() : '';
  ok(/^[a-f0-9]{64}$/.test(token), 'token is 32 random bytes in hex');
  eq((await anon.get('/private/state/setup-token.txt')).status, 403, 'the token file is not served');
  r = await anon.post('/api/admin/setup.php', { token: 'f'.repeat(64), ...OWNER }, { csrf: false });
  ok(r.status === 422 && r.data?.errors?.token, 'setup with a wrong token → 422');
  r = await anon.post('/api/admin/setup.php', { token, ...OWNER, password: 'short' }, { csrf: false });
  ok(r.status === 422 && r.data?.errors?.password === 'password_too_short', 'setup with an 5-character password → 422');
  r = await owner.post('/api/admin/setup.php', { token, ...OWNER }, { csrf: false });
  ok(r.status === 200 && r.data?.user?.role === 'owner', 'setup with the token creates the owner', r.text);
  owner.csrf = r.data?.csrf ?? '';
  ok(!existsSync(tokenFile), 'the token file is deleted');
  r = await anon.post('/api/admin/setup.php', { token, ...OWNER, email: 'second@example.com' }, { csrf: false });
  eq(r.status, 409, 'setup a second time → 409');

  const cookie = (owner.cookies.get('erglon_admin') ?? '');
  ok(/^[a-f0-9]{64}$/.test(cookie), 'session cookie is a 32-byte token');
  eq(sqlNum(`SELECT COUNT(*) FROM admin_sessions WHERE token_hash = SHA2('${cookie}', 256)`), 1, 'stored as SHA-256 only');

  r = await owner.post('/api/admin/users.php', { action: 'create', name: EDITOR.name, email: EDITOR.email, role: 'editor', password: EDITOR.password });
  ok(r.status === 200 && r.data?.user?.must_change_password === true, 'owner adds an editor with a temporary password', r.text);

  eq((await anon.get('/api/admin/products.php')).status, 401, 'no cookie → 401');
  r = await owner.post('/api/admin/products.php', { action: 'duplicate', id: 1 }, { csrf: 'nope' });
  eq(r.status, 403, 'wrong CSRF token → 403');
  r = await owner.post('/api/admin/products.php', { action: 'duplicate', id: 1 }, { csrf: false });
  eq(r.status, 403, 'missing CSRF token → 403');
  r = await owner.post('/api/admin/products.php', { action: 'duplicate', id: 1 }, { origin: 'https://evil.example' });
  eq(r.status, 403, 'foreign Origin → 403');
  r = await owner.post('/api/admin/products.php', { action: 'duplicate', id: 1 }, { origin: false });
  eq(r.status, 403, 'no Origin on an admin POST → 403');

  // Lockout: 5 failures per account in 15 minutes, then even the right password is refused.
  const probe = new Client();
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await probe.login(EDITOR.email, 'wrong password ' + i)).status);
  eq(codes, [401, 401, 401, 401, 401], 'five wrong passwords → 401 each');
  r = await probe.login(EDITOR.email, EDITOR.password);
  ok(r.status === 401 && r.data?.error === 'login_failed', 'the sixth attempt, even with the right password → locked out (same generic error)');
  r = await probe.login('nobody@example.com', 'whatever whatever');
  ok(r.status === 401 && r.data?.error === 'login_failed', 'unknown email → the same generic error');
  clearRateLimits();

  r = await editor.login(EDITOR.email, EDITOR.password);
  ok(r.status === 200 && r.data?.user?.mustChangePassword === true, 'editor signs in with the temporary password');
  r = await editor.get('/api/admin/products.php');
  ok(r.status === 403 && r.data?.error === 'must_change_password', 'until it is changed, the API refuses (403 must_change_password)');
  r = await editor.post('/api/admin/password.php', { action: 'change', current: EDITOR.password, password: EDITOR.email });
  ok(r.status === 422 && r.data?.errors?.password === 'password_is_email', 'the email address is refused as a password');
  EDITOR.password = 'editors-own-password-42';
  r = await editor.post('/api/admin/password.php', { action: 'change', current: 'temporary-pass-1234', password: EDITOR.password });
  eq(r.status, 200, 'editor sets their own password');
  eq((await editor.get('/api/admin/products.php')).status, 200, 'editor can now list products');
  eq((await editor.get('/api/admin/users.php')).status, 403, 'editor calling an owner screen (users) → 403');
  eq((await editor.get('/api/admin/settings.php')).status, 403, 'editor calling settings → 403');
  r = await editor.post('/api/admin/products.php', { action: 'delete', id: 1 });
  eq(r.status, 403, 'editor deleting permanently → 403');
  eq((await editor.post('/api/admin/users.php', { action: 'role', id: 2, role: 'owner' })).status, 403, 'editor promoting themselves → 403');

  r = await owner.post('/api/admin/users.php', { action: 'disable', id: sqlNum("SELECT id FROM admin_users WHERE role='owner'") });
  ok(r.status === 409, 'the owner can’t disable themselves (409)', r.text);
  r = await owner.post('/api/admin/users.php', { action: 'role', id: sqlNum("SELECT id FROM admin_users WHERE role='owner'"), role: 'editor' });
  ok(r.status === 409 && r.data?.error === 'last_owner', 'the last owner can’t be demoted (409)', r.text);

  // Session expiry: idle 30 minutes, absolute 12 hours.
  const editorId = sqlNum(`SELECT id FROM admin_users WHERE email = '${EDITOR.email}'`);
  sql(`UPDATE admin_sessions SET last_seen_at = NOW() - INTERVAL 31 MINUTE WHERE user_id = ${editorId}`);
  eq((await editor.get('/api/admin/products.php')).status, 401, 'after 31 idle minutes → 401');
  await editor.login(EDITOR.email, EDITOR.password);
  sql(`UPDATE admin_sessions SET expires_at = NOW() - INTERVAL 1 MINUTE WHERE user_id = ${editorId}`);
  eq((await editor.get('/api/admin/products.php')).status, 401, 'past the 12-hour limit → 401');
  r = await editor.login(EDITOR.email, EDITOR.password);
  eq(r.status, 200, 'signing in again works');
  const before = editor.cookies.get('erglon_admin');
  await editor.login(EDITOR.email, EDITOR.password);
  ok(editor.cookies.get('erglon_admin') !== before, 'a new token on every sign-in');

  // Password reset by email: single use, 30 minutes.
  const mails = mailCount();
  r = await anon.post('/api/admin/password.php', { action: 'forgot', email: EDITOR.email }, { csrf: false });
  eq(r.status, 200, 'forgot password → 200');
  const r2 = await anon.post('/api/admin/password.php', { action: 'forgot', email: 'nobody@example.com' }, { csrf: false });
  eq([r2.status, r2.text], [r.status, r.text], 'the same answer for an unknown address');
  eq(mailCount() - mails, 1, 'one reset mail (none for the unknown address)');
  const link = /#\/reset\/([a-f0-9]{64})/.exec(lastMail().body)?.[1] ?? '';
  ok(link.length === 64, 'the mail carries a reset link');
  r = await anon.post('/api/admin/password.php', { action: 'reset', token: link, password: 'brand-new-password-77' }, { csrf: false });
  eq(r.status, 200, 'reset with the link → 200');
  r = await anon.post('/api/admin/password.php', { action: 'reset', token: link, password: 'another-password-88' }, { csrf: false });
  ok(r.status === 422 && r.data?.errors?.token, 'the link works only once');
  eq((await editor.get('/api/admin/products.php')).status, 401, 'reset ends the old sessions');
  EDITOR.password = 'brand-new-password-77';
  eq((await editor.login(EDITOR.email, EDITOR.password)).status, 200, 'sign in with the new password');

  r = await owner.post('/api/admin/session.php', { action: 'logout' });
  eq(r.status, 200, 'sign out');
  eq((await owner.get('/api/admin/products.php')).status, 401, 'signed out → 401');
  r = await owner.login(OWNER.email, OWNER.password);
  eq(r.status, 200, 'owner signs in again');
  ok(sqlNum("SELECT COUNT(*) FROM audit_log WHERE action IN ('login','login_failed','setup','password_reset')") >= 5, 'logins, failures, setup and reset are in the audit log');
}

// ---------------------------------------------------------------------------------------------------------
function pagesFor(slug) {
  return LANGS.map((l) => `${pre(l)}product/${slug}/index.html`);
}

async function lifeCycle() {
  section('6. Product life cycle');
  const slug = `qa-core-${RUN}`;
  const name = `QA Core ${RUN}`;
  let r = await owner.post('/api/admin/products.php', {
    action: 'create',
    name,
    slug,
    category_id: 1,
    summary: 'A test thermal core used by the API checks.',
    description_md: '## Overview\n\nA **test** product with a [link](/contact-us/).',
    highlights: ['640 × 512 detector', '12 µm pitch'],
    specs: [{ title: 'Sensor', rows: [{ label: 'Resolution', value: '640 × 512' }, { label: 'Pixel pitch', value: '12 µm' }] }],
    spec_tables: [{ title: 'Variants', columns: ['Model', 'Lens'], rows: [['A', '9 mm'], ['B', '13 mm']] }],
    related: [1, 2],
    video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    fov_h: '48.5',
    fov_v: '37.6',
  });
  ok(r.status === 200 && r.data?.id > 0, 'create a draft', r.text);
  const id = r.data?.id;
  let rev = r.data?.product?.revision;
  eq((await new Client().get(`/api/product.php?slug=${slug}&lang=en`)).status, 404, 'a draft is not public (404)');
  ok(!exists(`product/${slug}/index.html`), 'a draft has no page file');

  r = await owner.post('/api/admin/products.php', { action: 'create', name: 'Dup', slug, category_id: 1, summary: 'x' });
  ok(r.status === 422 && r.data?.errors?.slug === 'slug_taken', 'a taken slug → 422');
  r = await owner.post('/api/admin/products.php', { action: 'create', name: 'Bad', slug: 'Bad Slug!', category_id: 1, summary: 'x' });
  ok(r.status === 422 && r.data?.errors?.slug === 'invalid_slug', 'a malformed slug → 422');
  r = await owner.post('/api/admin/products.php', { action: 'create', name: 'Long', category_id: 1, summary: 'x'.repeat(201) });
  ok(r.status === 422 && r.data?.errors?.summary === 'too_long', 'a summary over 200 characters → 422');
  r = await owner.post('/api/admin/products.php', { action: 'create', name: 'Vid', category_id: 1, summary: 'x', video_url: 'https://evil.example/v.mp4' });
  ok(r.status === 422 && r.data?.errors?.video_url, 'a video that is not YouTube or Vimeo → 422');

  r = await owner.post('/api/admin/products.php', { action: 'publish', id, revision: rev });
  ok(r.status === 200 && r.data?.product?.status === 'published', 'publish', r.text);
  ok(r.data?.publish?.ok === true, 'the publisher ran without error', JSON.stringify(r.data?.publish));
  rev = r.data?.product?.revision;
  for (const [i, l] of LANGS.entries()) {
    const f = pagesFor(slug)[i];
    if (!ok(exists(f), `${f} exists`)) continue;
    const html = read(f);
    ok(new RegExp(`<title>${name} — `).test(html), `${l}: <title> is "{name} — {category} | ERGLON"`);
    eq((html.match(/hreflang="/g) ?? []).length, 8, `${l}: 7 hreflang links + x-default`);
    ok(html.includes('"@type":"Product"') && html.includes('"@type":"BreadcrumbList"'), `${l}: Product and BreadcrumbList JSON-LD`);
    ok(new RegExp(`<script type="application/json" id="page-data">[^<]*"slug":"${slug}"`).test(html), `${l}: embedded page data`);
    ok(!/%%[A-Z_0-9]+%%|<!--slot:|x-template/.test(html), `${l}: no leftover template tokens`);
  }
  for (const l of LANGS) ok(read(`${pre(l)}products/index.html`).includes(name), `${l} catalogue page lists it`);
  ok(read('sitemap-products.xml').includes(`/product/${slug}/`), 'sitemap-products.xml lists it');
  const pr = await new Client().get(`/api/product.php?slug=${slug}&lang=de`);
  const dh = pr.data?.product?.detailsHtml ?? '';
  ok(pr.status === 200 && dh.includes('data-fov') && dh.includes('48.5') && dh.includes('data-video="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'), 'product.php: field of view and a click-to-load YouTube (nocookie) video');

  // Translation: French summary shows, then an English edit makes it fall back.
  r = await owner.post('/api/admin/translations.php', { action: 'save', product_id: id, lang: 'fr', values: { summary: 'Un cœur de test pour les vérifications.', name: `Cœur QA ${RUN}` } });
  ok(r.status === 200 && r.data?.langs?.fr?.states?.summary === 'translated', 'save a French summary and name', r.text);
  let fr = await new Client().get(`/api/product.php?slug=${slug}&lang=fr`);
  eq(fr.data?.product?.summary, 'Un cœur de test pour les vérifications.', 'French summary shows in French');
  ok(read(`fr/product/${slug}/index.html`).includes('Un cœur de test pour les vérifications.'), 'and in the French page file');
  r = await owner.post('/api/admin/translations.php', { action: 'save', product_id: id, lang: 'fr', values: { highlights: ['un seul'] } });
  ok(r.status === 422 && r.data?.errors?.highlights === 'shape', 'a translation with a different shape → 422');

  const detail = (await owner.get(`/api/admin/products.php?id=${id}`)).data?.product;
  r = await owner.post('/api/admin/products.php', { ...detail, action: 'save', id, revision: rev, related: detail.related.map((x) => x.id), summary: 'An edited English summary.' });
  ok(r.status === 200, 'edit the English summary', r.text);
  const newRev = r.data?.product?.revision;
  fr = await new Client().get(`/api/product.php?slug=${slug}&lang=fr`);
  eq(fr.data?.product?.summary, 'An edited English summary.', 'the outdated French summary stops showing');
  eq(fr.data?.product?.name, `Cœur QA ${RUN}`, 'the unchanged French name still shows');
  ok(!read(`fr/product/${slug}/index.html`).includes('Un cœur de test'), 'the French page file was republished');
  r = await owner.get(`/api/admin/translations.php?product=${id}`);
  eq(r.data?.langs?.fr?.states?.summary, 'outdated', 'the admin shows it as Outdated');
  r = await owner.post('/api/admin/translations.php', { action: 'save', product_id: id, lang: 'fr', values: {}, confirm: ['summary'] });
  eq(r.data?.langs?.fr?.states?.summary, 'translated', '"Still correct" re-confirms it');

  r = await owner.post('/api/admin/products.php', { ...detail, action: 'save', id, revision: rev, related: [], summary: 'Stale save.' });
  ok(r.status === 409 && r.data?.error === 'conflict', 'saving with an old revision → 409 conflict', r.text);

  // Slug change: the old address redirects.
  const slug2 = `${slug}-b`;
  r = await owner.post('/api/admin/products.php', { ...detail, action: 'save', id, revision: newRev, related: [], slug: slug2, summary: 'An edited English summary.' });
  ok(r.status === 200, 'change the slug of a published product', r.text);
  const red = await new Client().get(`/api/product.php?slug=${slug}&lang=en`);
  eq(red.data?.redirect, slug2, 'the old slug answers with a redirect');
  ok(!exists(`product/${slug}/index.html`) && exists(`product/${slug2}/index.html`), 'old page removed, new page written');
  rev = r.data?.product?.revision;

  // Trash: gone at once; restore: back.
  r = await owner.post('/api/admin/products.php', { action: 'trash', id, revision: rev });
  eq(r.status, 200, 'move to Trash');
  ok(pagesFor(slug2).every((f) => !exists(f)), 'every page file is gone');
  ok(!exists(`product/${slug2}`), 'and its folder');
  eq((await new Client().get(`/api/product.php?slug=${slug2}&lang=en`)).status, 404, 'the API says 404');
  ok(!read('products/index.html').includes(name) && !read('sitemap-products.xml').includes(slug2), 'catalogue and sitemap no longer list it');
  r = await owner.post('/api/admin/products.php', { action: 'restore', id });
  eq(r.status, 200, 'restore');
  ok(pagesFor(slug2).every((f) => exists(f)), 'its pages are back in every language');
  eq((await new Client().get(`/api/product.php?slug=${slug2}&lang=en`)).status, 200, 'and the API serves it again');

  // Duplicate, unpublish, reorder.
  r = await owner.post('/api/admin/products.php', { action: 'duplicate', id });
  const dupId = r.data?.id;
  const dup = (await owner.get(`/api/admin/products.php?id=${dupId}`)).data?.product;
  ok(dup?.status === 'draft' && dup.slug === `${slug2}-copy` && dup.specs.length === 1, 'duplicate makes a draft copy with the specs', JSON.stringify(dup?.slug));
  r = await owner.post('/api/admin/products.php', { action: 'unpublish', id });
  ok(r.status === 200 && !exists(`product/${slug2}/index.html`), 'unpublish removes the page');
  await owner.post('/api/admin/products.php', { action: 'publish', id });
  const ids = (await owner.get('/api/admin/products.php?category=1&per=200')).data.items.map((x) => x.id);
  r = await owner.post('/api/admin/products.php', { action: 'reorder', category_id: 1, ids: [id, ...ids.filter((x) => x !== id)] });
  eq(r.status, 200, 'reorder within a category');
  const cat = await new Client().get('/api/catalog.php?lang=en');
  ok(cat.data?.categories?.[0]?.cardsHtml?.indexOf(name) < cat.data?.categories?.[0]?.cardsHtml?.indexOf('TruVision 640 PRO'), 'the catalogue follows the new order');
  r = await owner.post('/api/admin/products.php', { action: 'reorder', category_id: 1, ids });
  r = await editor.post('/api/admin/products.php', { action: 'trash', id: dupId });
  eq(r.status, 200, 'an editor can move a product to the Trash');
  r = await owner.post('/api/admin/products.php', { action: 'delete', id: dupId });
  ok(r.status === 200 && sqlNum(`SELECT COUNT(*) FROM products WHERE id = ${dupId}`) === 0, 'an owner can delete it permanently');
  ok(sqlNum(`SELECT COUNT(*) FROM audit_log WHERE entity = 'product' AND action IN ('create','update','publish','trash','restore','delete')`) >= 6, 'every step is in the audit log');
  return { id, slug: slug2, name };
}

// ---------------------------------------------------------------------------------------------------------
async function hostileName() {
  section('7. A hostile product name');
  const evil = `<img src=x onerror=alert(1)>"'</script>`;
  const slug = `qa-evil-${RUN}`;
  let r = await owner.post('/api/admin/products.php', {
    action: 'create',
    name: evil,
    slug,
    category_id: 1,
    summary: `${evil} summary`,
    description_md: `${evil}\n\n[x](javascript:alert(1)) **${evil}**`,
    highlights: [evil],
    specs: [{ title: evil, rows: [{ label: evil, value: evil }] }],
  });
  const id = r.data?.id;
  r = await owner.post('/api/admin/products.php', { action: 'publish', id });
  eq(r.status, 200, 'publish it');
  for (const l of ['en', 'bg']) {
    const html = read(`${pre(l)}product/${slug}/index.html`);
    ok(!html.includes('<img src=x'), `${l}: no live <img> from the name`);
    ok(!/<script[^>]*>[^]*?<\/script>[^]*?onerror/.test(html.replace(/<script type="application\/(?:json|ld\+json)"[^>]*>[^<]*<\/script>/g, '')) || !html.includes('onerror=alert(1)>'), `${l}: no executable markup`);
    ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'), `${l}: the text appears escaped, shown literally`);
    const scripts = [...html.matchAll(/<script type="application\/(?:json|ld\+json)"[^>]*>([^]*?)<\/script>/g)].map((m) => m[1]);
    ok(scripts.length >= 3 && scripts.every((s) => !s.includes('<')), `${l}: JSON in <script> blocks has no raw "<"`);
    ok(!html.includes('href="javascript:'), `${l}: no javascript: link`);
  }
  const cat = read('products/index.html');
  ok(!cat.includes('<img src=x') && cat.includes('&lt;img src=x'), 'the catalogue page escapes it too');
  await owner.post('/api/admin/products.php', { action: 'trash', id });
  await owner.post('/api/admin/products.php', { action: 'delete', id });
  ok(!exists(`product/${slug}/index.html`), 'cleaned up');
}

// ---------------------------------------------------------------------------------------------------------
async function uploads(p) {
  section('8. Uploads');
  const snapshot = () => listFiles(DIST, ['uploads', 'private/state', 'private/logs']).filter((f) => !PAGE_RE.test(f));
  const before = snapshot();
  const rev = () => sqlNum(`SELECT revision FROM products WHERE id = ${p.id}`);
  const upload = async (file, name, type, extra = {}) => {
    const f = new FormData();
    f.append('action', extra.action ?? 'upload_image');
    for (const [k, v] of Object.entries({ product_id: String(p.id), revision: String(rev()), ...extra })) if (k !== 'action') f.append(k, v);
    f.append('file', new Blob([file], { type }), name);
    return owner.req('POST', '/api/admin/media.php', { form: f });
  };
  const jpeg = await sharp({ create: { width: 2000, height: 1500, channels: 3, background: { r: 30, g: 60, b: 120 } } })
    .composite([{ input: Buffer.from('<svg width="800" height="600"><circle cx="400" cy="300" r="250" fill="orange"/></svg>'), top: 400, left: 600 }])
    .withMetadata({ exif: { IFD0: { Copyright: 'QA', ImageDescription: 'secret-gps' } } })
    .jpeg()
    .toBuffer();
  let r = await upload(jpeg, 'photo.jpg', 'image/jpeg');
  ok(r.status === 200 && r.data?.image?.id > 0, 'a real JPEG uploads', r.text);
  const base = sqlVal(`SELECT path_base FROM product_images WHERE id = ${r.data?.image?.id ?? 0}`);
  ok(/^\/uploads\/products\/\d+\/[a-f0-9]{16}$/.test(base), 'stored as /uploads/products/<id>/<16 hex>', base);
  eq(sqlVal(`SELECT widths FROM product_images WHERE id = ${r.data?.image?.id ?? 0}`), '[480,960,1600]', 'three widths: 480, 960, 1600');
  const files = ['480.webp', '960.webp', '1600.webp', 'og.jpg'].map((s) => join(UPLOADS, base.replace(/^\/uploads\//, '') + '.' + s));
  ok(files.every((f) => existsSync(f)), 'three WebP files and a link-preview JPEG on disk');
  if (existsSync(files[2])) {
    const meta = await sharp(files[2]).metadata();
    ok(meta.format === 'webp' && meta.width === 1600 && !meta.exif, '1600 px WebP without the camera metadata', JSON.stringify({ f: meta.format, w: meta.width, exif: Boolean(meta.exif) }));
  }
  const og = existsSync(files[3]) ? await sharp(files[3]).metadata() : {};
  ok(og.width === 1200 && og.height === 630, 'link preview is 1200 × 630');
  const served = await fetchDrained(`${BASE}${base}.960.webp`);
  ok(served.status === 200 && (served.headers.get('content-type') ?? '').includes('image/webp'), 'the image is served from /uploads/');
  const small = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#888' } }).png().toBuffer();
  r = await upload(small, 'small.png', 'image/png');
  ok(r.status === 200 && JSON.stringify(sqlVal(`SELECT widths FROM product_images WHERE id = ${r.data?.image?.id ?? 0}`)) === JSON.stringify('[480,600]'), 'a 600 px PNG is never upscaled (480, 600)');

  r = await upload(Buffer.from('<?php echo "pwned"; ?>'), 'shell.jpg', 'image/jpeg');
  ok(r.status === 422 && r.data?.errors?.file === 'invalid_image', 'a PHP file named .jpg → refused', r.text);
  r = await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect width="10" height="10"/></svg>'), 'x.svg', 'image/svg+xml');
  ok(r.status === 422 && r.data?.errors?.file === 'invalid_image', 'an SVG → refused');
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  r = await upload(gif, 'x.gif', 'image/gif');
  ok(r.status === 422 && r.data?.errors?.file === 'invalid_image', 'a GIF → refused');
  const big = Buffer.concat([jpeg, Buffer.alloc(9 * 1024 * 1024 - jpeg.length + 1, 0)]);
  r = await upload(big, 'big.jpg', 'image/jpeg');
  ok(r.status === 413 && r.data?.errors?.file === 'too_large', 'a 9 MB image → 413', r.text);
  r = await upload(Buffer.from('not a pdf at all'), 'doc.pdf', 'application/pdf', { action: 'add_doc', title: 'Fake', kind: 'datasheet', access: 'public' });
  ok(r.status === 422 && r.data?.errors?.file === 'invalid_pdf', 'a non-PDF named .pdf → refused', r.text);
  r = await upload(Buffer.from('<?php phpinfo();'), '../../evil.php', 'application/pdf', { action: 'add_doc', title: 'Evil', kind: 'other', access: 'public' });
  ok(r.status === 422, 'a PHP file with a path in its name → refused');
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
  r = await upload(pdf, 'Data Sheet (final).pdf', 'application/pdf', { action: 'add_doc', title: 'QA Datasheet', kind: 'datasheet', access: 'public' });
  ok(r.status === 200 && /^\/uploads\/docs\/[a-f0-9]{16}-qa-datasheet\.pdf$/.test(r.data?.document?.file_path ?? ''), 'a real PDF is stored as /uploads/docs/<hex>-<title>.pdf', r.text);
  const docPath = r.data?.document?.file_path ?? '';
  r = await owner.post('/api/admin/media.php', { action: 'add_doc', product_id: p.id, title: 'On request only', kind: 'manual', access: 'public' });
  ok(r.status === 422 && r.data?.errors?.file === 'pdf_required', 'a public download without a PDF → 422');
  const pub = await new Client().get(`/api/product.php?slug=${p.slug}&lang=en`);
  ok(pub.data?.product?.detailsHtml?.includes(docPath), 'the public PDF is linked from the product');
  const bases = new Set([...(pub.data?.product?.detailsHtml ?? '').matchAll(/\/uploads\/products\/\d+\/([a-f0-9]{16})\.\d+\.webp/g)].map((m) => m[1]));
  eq(bases.size, 2, 'the product gallery shows both uploaded images');

  const after = snapshot();
  eq(after.filter((f) => !before.includes(f)), [], 'nothing new outside uploads/ and the published pages');
  ok(listFiles(UPLOADS).every((f) => /^(index\.html|products\/(index\.html|\d+\/(index\.html|[a-f0-9]{16}\.(\d+\.(webp|jpg)|og\.jpg))))$|^docs\/(index\.html|[a-f0-9]{16}-[a-z0-9-]+\.pdf)$/.test(f)), 'every file in uploads/ has a generated name', listFiles(UPLOADS).join(' '));
}

// ---------------------------------------------------------------------------------------------------------
async function machineTranslation(p) {
  section('11. Machine translation (10.5, mock translator: no network)');
  let r = await owner.post('/api/admin/translations.php', { action: 'machine', product_id: p.id, langs: ['de'] });
  ok(r.status === 409 && r.data?.error === 'translator_off', 'without a key or the mock → 409 translator_off', r.text);
  sql("INSERT INTO settings (name, value) VALUES ('translator', 'mock') ON DUPLICATE KEY UPDATE value = 'mock'");
  try {
    r = await owner.get(`/api/admin/translations.php?product=${p.id}`);
    eq(r.data?.machine, true, 'the translations view offers machine translation');
    r = await owner.post('/api/admin/translations.php', { action: 'machine', product_id: p.id, langs: ['de', 'bg'] });
    ok(r.status === 200 && r.data?.done?.de?.includes('description_md'), 'machine-translate German and Bulgarian', r.text.slice(0, 400));
    const de = r.data?.langs?.de ?? {};
    ok(String(de.values?.summary ?? '').startsWith('[de] '), 'the summary came back from the translator', de.values?.summary);
    eq([de.states?.summary, de.origins?.summary], ['translated', 'machine'], 'it counts as translated and is marked machine');
    const md = String(de.values?.description_md ?? '');
    ok(md.includes('## ') && md.includes('**') && md.includes('](/contact-us/)'), 'Markdown heading, bold and link survive the round trip', md);
    const hl = de.values?.highlights ?? [];
    ok(hl.length === 2 && hl[1].includes('12 µm'), 'highlights keep their figures', JSON.stringify(hl));
    const specRow = de.values?.specs?.[0]?.rows?.[0] ?? {};
    eq(specRow.value, '640 × 512', 'a value made only of figures is copied, never sent');
    ok(String(specRow.label ?? '').startsWith('[de] '), 'its label was translated', JSON.stringify(specRow));
    const pub = await new Client().get(`/api/product.php?slug=${p.slug}&lang=bg`);
    ok(String(pub.data?.product?.summary ?? '').startsWith('[bg] '), 'the Bulgarian page shows the machine translation at once');
    r = await owner.post('/api/admin/translations.php', { action: 'machine', product_id: p.id, langs: ['de'] });
    eq(r.data?.done ?? {}, {}, 'a second run sends nothing: everything is already translated');
    ok(sqlNum("SELECT COUNT(*) FROM audit_log WHERE action = 'machine_translate'") >= 1, 'machine translation is in the audit log');
  } finally {
    sql("DELETE FROM settings WHERE name = 'translator'");
  }
}

// ---------------------------------------------------------------------------------------------------------
async function publisher() {
  section('9. Publisher');
  const buildFile = join(DIST, 'private/build.json');
  const marker = join(DIST, 'private/state/published-build.txt');
  const original = readFileSync(buildFile, 'utf8');
  const build = JSON.parse(original);
  try {
    writeFileSync(buildFile, JSON.stringify({ ...build, id: 'qa' + RUN.padEnd(14, '0') }, null, 1));
    await new Client().get('/api/catalog.php?lang=en');
    eq(readFileSync(marker, 'utf8').trim(), 'qa' + RUN.padEnd(14, '0'), 'a new build id → the next API call republishes');
  } finally {
    writeFileSync(buildFile, original);
    await new Client().get('/api/catalog.php?lang=en');
  }
  eq(readFileSync(marker, 'utf8').trim(), build.id, 'and back to the real build');
  const reserved = build.reserved?.[0];
  const r = await owner.post('/api/admin/products.php', { action: 'create', name: 'Reserved', slug: reserved, category_id: 1, summary: 'x' });
  ok(r.status === 422 && r.data?.errors?.slug === 'reserved', `a reserved slug (${reserved}) → 422`, r.text);

  // A read-only site folder: the API still answers and the dashboard says so.
  const name = 'erglon-php-ro';
  const roPort = PORT + 4;
  docker(['rm', '-f', name]);
  const run = docker(['run', '-d', '--name', name, '--network', 'erglon_default', '-p', `127.0.0.1:${roPort}:8080`, '-e', 'DB_HOST=erglon-db', '-v', `${ROOT}:/app:ro`, 'erglon-php-harness']);
  if (!ok(run.status === 0, 'start a copy of the site on a read-only folder', run.stderr)) return;
  try {
    const roBase = `http://127.0.0.1:${roPort}`;
    await waitFor(async () => (await fetchDrained(`${roBase}/api/health.php`)).ok);
    const c = new Client(roBase);
    eq((await c.get('/api/catalog.php?lang=en')).status, 200, 'read-only: catalog.php still answers');
    eq((await c.get(`/api/product.php?slug=${PRODUCT}&lang=bg`)).status, 200, 'read-only: product.php still answers');
    await c.login(OWNER.email, OWNER.password);
    const d = await c.get('/api/admin/dashboard.php');
    ok(d.status === 200 && d.data?.publisher?.writable === false, 'read-only: the dashboard reports it', JSON.stringify(d.data?.publisher));
    const save = await c.post('/api/admin/products.php', { action: 'unpublish', id: 1 });
    ok(save.status === 200 && save.data?.publish?.ok === false && save.data.publish.error === 'not_writable', 'read-only: a change is saved and the answer says pages were not written', save.text);
    await c.post('/api/admin/products.php', { action: 'publish', id: 1 });
  } finally {
    docker(['rm', '-f', name]);
  }
  await owner.post('/api/admin/dashboard.php', { action: 'republish' });
}

// ---------------------------------------------------------------------------------------------------------
async function healthDbDown() {
  section('1b. health.php with the database stopped');
  if (skipDbStop) return console.log('  (skipped: --skip-db-stop)');
  docker(['stop', 'erglon-db']);
  try {
    const r = await new Client().get('/api/health.php');
    ok(r.status === 500 && r.data?.db === false && r.data?.ok === false, 'database stopped → 500 with db: false', `${r.status} ${r.text}`);
    const c = await new Client().get('/api/catalog.php?lang=en');
    ok(c.status >= 500 && c.status < 600, 'catalog.php answers 5xx, not a PHP error page', `${c.status}`);
  } finally {
    docker(['start', 'erglon-db']);
    await waitFor(async () => docker(['inspect', '-f', '{{.State.Health.Status}}', 'erglon-db']).stdout.trim() === 'healthy', { tries: 120 });
    await waitFor(async () => (await fetchDrained(`${BASE}/api/health.php`)).ok);
  }
  eq((await new Client().get('/api/health.php')).status, 200, 'database back → 200');
}

await preflight();
try {
  await privateFiles();
  await health();
  await enquiries();
  await dryRun();
  await publicApi();
  await adminAuth();
  const p = await lifeCycle();
  await hostileName();
  await uploads(p);
  await machineTranslation(p);
  await publisher();
  await healthDbDown();
} catch (e) {
  ok(false, 'the run crashed', e.stack);
}
if (!keep) {
  // Leave the site as the seed made it: the seed database, no admin, every page republished.
  try {
    await resetSite();
    console.log('\n(site reset to the seed; --keep leaves the test data in place)');
  } catch (e) {
    ok(false, 'reset the site after the run', e.message);
  }
}
await sleep(10);
process.exit(summary() ? 1 : 0);
