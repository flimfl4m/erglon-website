// Post-build checks. Fails the build if the deployable dist/ is wrong; then writes
// private/build.json (build id, template and string files with their SHA-1, reserved product slugs, reserved
// top-level names).
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const LANGS = ['en', 'fr', 'de', 'uk', 'it', 'es', 'bg'];
// Top-level names no news post can take; PHP reads them from build.json as reservedTop.
const reservedTop = JSON.parse(readFileSync(join(ROOT, 'src/content/reserved.json'), 'utf8')).top;
const RESERVED = new Set(reservedTop);
const problems = [];
const fail = (m) => problems.push(m);
const sha1 = (buf) => createHash('sha1').update(buf).digest('hex');

function walk(dir) {
  const outList = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) outList.push(...walk(p));
    else outList.push(p);
  }
  return outList;
}
const files = walk(DIST).map((p) => relative(DIST, p).split('\\').join('/')).sort();
const has = (rel) => existsSync(join(DIST, rel));
const read = (rel) => readFileSync(join(DIST, rel), 'utf8');

// 1. Every expected page exists in every language it has.
const pre = JSON.parse(readFileSync(join(ROOT, '.ssr/prerender.json'), 'utf8'));
const allLangs = ['/', '/about-us/', '/products/', '/oled-displays/', '/next-level-media-processors/', '/news/', '/contact-us/', '/terms-and-conditions/', '/privacy-policy/', '/404/'];
for (const rest of allLangs) for (const l of LANGS) {
  const rel = (l === 'en' ? rest : `/${l}${rest}`).replace(/^\//, '') + 'index.html';
  if (!has(rel)) fail(`missing page ${rel}`);
}
if (!has('george-stantchev/index.html')) fail('missing george-stantchev/index.html');
for (const p of pre.pages) if (!has(p.replace(/^\//, '') + 'index.html')) fail(`missing page ${p}`);
// The publisher's templates: product, catalogue, post and news in every language, and nothing else.
const TEMPLATES = LANGS.flatMap((l) => ['product', 'products', 'post', 'news'].map((t) => `${t}.${l}.html`));
for (const t of TEMPLATES) if (!has(`private/templates/${t}`)) fail(`missing template ${t}`);
for (const f of files.filter((x) => x.startsWith('private/templates/'))) if (!TEMPLATES.includes(f.slice('private/templates/'.length))) fail(`unexpected template ${f}`);
for (const l of LANGS) if (!has(`private/i18n/${l}.json`)) fail(`missing private/i18n/${l}.json`);
// The publisher uses a build only when every file build.json lists has a name it accepts (Publisher.php buildComplete).
const PUB_NAME = /^[a-z]+\.?[a-z]*\.?(html|json)$/;
for (const f of files.filter((x) => /^private\/(templates|i18n)\//.test(x))) if (!PUB_NAME.test(f.split('/').pop())) fail(`${f}: a name the publisher won't load`);
// The build's news pages are the defaults that load the list from the API (replace mode); the publisher writes the real ones.
for (const l of LANGS) {
  const rel = (l === 'en' ? '' : `${l}/`) + 'news/index.html';
  if (has(rel) && (!/<html\b[^>]*\sdata-render="replace"/.test(read(rel)) || /\sdata-news=/.test(read(rel)))) fail(`${rel} must be the replace-mode default page`);
}
if (!has('admin/index.html')) fail('missing admin/index.html');

// 2. The fixed .htaccess files and the config example are byte-identical to the copies in scripts/fixtures/.
const same = (a, b) => existsSync(a) && existsSync(b) && Buffer.compare(readFileSync(a), readFileSync(b)) === 0;
if (!same(join(DIST, '.htaccess'), join(ROOT, 'scripts/fixtures/htaccess.root'))) fail('dist/.htaccess differs from scripts/fixtures/');
if (!same(join(DIST, 'private/.htaccess'), join(ROOT, 'scripts/fixtures/htaccess.private'))) fail('dist/private/.htaccess differs from scripts/fixtures/');
if (!same(join(DIST, 'private/config.example.php'), join(ROOT, 'scripts/fixtures/config.example.php'))) fail('config.example.php differs from scripts/fixtures/');

// 3. Required PHP files; config.php without placeholders.
for (const f of ['api/bootstrap.php', 'api/health.php', 'api/enquiry.php', 'private/config.example.php']) if (!has(f)) fail(`missing ${f}`);
if (!has('private/config.php')) fail('missing private/config.php (copy public/private/config.example.php and fill it in)');
else {
  const cfg = read('private/config.php');
  const strings = [...cfg.matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]);
  const bad = strings.filter((v) => /DATABASE-NAME|website@DOMAIN|https:\/\/DOMAIN|^your_|changeme|xxx|^<.*>$/i.test(v));
  if (bad.length) fail(`private/config.php has placeholder values: ${bad.join(', ')}`);
}

// 4. No runtime files in the build.
const stubs = new Set(pre.stubs.map((s) => s.replace(/^\//, '')));
for (const f of files) {
  if (f.startsWith('uploads/')) fail(`runtime upload in build: ${f}`);
  if (f.startsWith('private/state/')) fail(`runtime state in build: ${f}`);
  if (/^private\/logs\/(?!\.gitkeep$)/.test(f) || /\.log$/.test(f)) fail(`log file in build: ${f}`);
  const pm = /^(?:(?:fr|de|uk|it|es|bg)\/)?product\/([^/]+)\//.exec(f);
  if (pm && !stubs.has(`product/${pm[1]}/`)) fail(`a product page is in the build (the publisher writes those): ${f}`);
}

// 4b. Every name at the top of dist/ and of each dist/<lang>/ is one src/content/reserved.json reserves, so no post
// can take it. A folder outside the list with a page in it is most likely a post page, which the publisher writes.
for (const dir of ['', ...LANGS.filter((l) => l !== 'en')]) {
  if (!existsSync(join(DIST, dir))) continue;
  for (const n of readdirSync(join(DIST, dir)).filter((x) => !x.startsWith('.'))) {
    if (RESERVED.has(n)) continue;
    const where = `dist/${dir ? dir + '/' : ''}${n}`;
    fail(existsSync(join(DIST, dir, n, 'index.html'))
      ? `${where}/ is a page outside src/content/reserved.json (a post page in the build? The publisher writes posts)`
      : `${where} is not in src/content/reserved.json (add the name there)`);
  }
}

// 5. No precompressed or source-map files; 6. ASCII names only.
for (const f of files) {
  if (/\.(br|gz|map)$/.test(f)) fail(`forbidden file: ${f}`);
  if (/[^\x20-\x7e]/.test(f)) fail(`non-ASCII file name: ${f}`);
}

// 7. noindex only where it belongs.
const noindex = (rel) => /<meta name="robots" content="noindex">/.test(read(rel));
if (!noindex('404/index.html')) fail('/404/ lacks noindex');
if (!noindex('admin/index.html')) fail('/admin/ lacks noindex');
if (noindex('index.html')) fail('/ must not carry noindex');

if (problems.length) {
  console.error(`postbuild: ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`);
  process.exit(1);
}

// build.json
const hashOf = (rel) => sha1(readFileSync(join(DIST, rel)));
const templates = Object.fromEntries(files.filter((f) => f.startsWith('private/templates/')).map((f) => [f.slice('private/templates/'.length), hashOf(f)]));
const i18n = Object.fromEntries(files.filter((f) => f.startsWith('private/i18n/')).map((f) => [f.slice('private/i18n/'.length), hashOf(f)]));
const idSource = files.filter((f) => f !== 'private/config.php' && f !== 'private/build.json').map((f) => `${f}:${hashOf(f)}`).join('\n');
const reserved = [...stubs].map((s) => /^product\/([^/]+)\/$/.exec(s)?.[1]).filter(Boolean).sort();
const build = { id: sha1(idSource).slice(0, 16), built: new Date().toISOString(), templates, i18n, reserved, reservedTop: [...reservedTop].sort() };
writeFileSync(join(DIST, 'private/build.json'), JSON.stringify(build, null, 1) + '\n');
console.log(`postbuild: ok, ${files.length} files, build ${build.id}`);
