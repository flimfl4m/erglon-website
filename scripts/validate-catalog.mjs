// Validates content/catalog/: node scripts/validate-catalog.mjs [--lang xx]
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  productSchema, productTranslationSchema, categorySchema, categoryTranslationSchema, structureProblems, OTHER_LANGS,
} from './lib/catalog-schema.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CAT = join(ROOT, 'content/catalog');
// The recovered copy of the old site, for the product pictures' originals. Without it, each picture must already be
// processed: listed in content/catalog/images.json, with its files in public/.
const SOURCE_DIR = process.env.ERGLON_SOURCE ?? 'source';
const HAVE_SOURCE = existsSync(SOURCE_DIR);
const IMAGES = JSON.parse(readFileSync(join(ROOT, 'content/catalog/images.json'), 'utf8'));
const onlyLang = process.argv.includes('--lang') ? process.argv[process.argv.indexOf('--lang') + 1] : null;

let errors = 0;
const fail = (where, msg) => { errors++; console.error(`✗ ${where}: ${msg}`); };
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));

function check(schema, data, where) {
  const r = schema.safeParse(data);
  if (!r.success) for (const i of r.error.issues) fail(where, `${i.path.join('.') || '(root)'}: ${i.message}`);
  return r.success ? r.data : null;
}

const cats = check(categorySchema.array().min(1), read(join(CAT, 'categories.json')), 'categories.json') ?? [];
const catSlugs = new Set(cats.map((c) => c.slug));

const files = readdirSync(join(CAT, 'products')).filter((f) => /^[a-z0-9-]+\.json$/.test(f));
const products = new Map();
for (const f of files) {
  const p = check(productSchema, read(join(CAT, 'products', f)), f);
  if (!p) continue;
  if (`${p.slug}.json` !== f) fail(f, `slug "${p.slug}" does not match the file name`);
  if (!catSlugs.has(p.category)) fail(f, `unknown category ${p.category}`);
  for (const img of p.images) {
    if (HAVE_SOURCE) {
      const abs = img.src.startsWith('/') ? img.src : join(SOURCE_DIR, img.src);
      if (!existsSync(abs)) fail(f, `image not found: ${img.src}`);
      continue;
    }
    const done = IMAGES[`${p.slug}:${img.src}`];
    if (!done) fail(f, `image not processed (not in images.json): ${img.src}`);
    else if (!done.widths.every((w) => existsSync(join(ROOT, 'public', `${done.base}.${w}.webp`)))) fail(f, `processed files missing: public${done.base}.*.webp`);
  }
  for (const d of p.documents) if (d.file && !existsSync(join(ROOT, 'public', d.file))) fail(f, `document file missing: public${d.file}`);
  products.set(p.slug, p);
}
for (const p of products.values()) {
  for (const r of p.related) if (!products.has(r)) fail(`${p.slug}.json`, `related product ${r} does not exist`);
  if (p.related.includes(p.slug)) fail(`${p.slug}.json`, 'relates to itself');
}

for (const lang of OTHER_LANGS) {
  if (onlyLang && lang !== onlyLang) continue;
  const cf = join(CAT, `categories.${lang}.json`);
  if (existsSync(cf)) {
    const tr = check(categoryTranslationSchema, read(cf), `categories.${lang}.json`);
    if (tr) for (const k of Object.keys(tr)) if (!catSlugs.has(k)) fail(`categories.${lang}.json`, `unknown category ${k}`);
  }
  for (const p of products.values()) {
    const tf = join(CAT, 'products', `${p.slug}.${lang}.json`);
    if (!existsSync(tf)) continue;
    const tr = check(productTranslationSchema, read(tf), `${p.slug}.${lang}.json`);
    if (tr) for (const s of structureProblems(p, tr)) fail(`${p.slug}.${lang}.json`, s);
  }
}

console.log(`${products.size} products, ${cats.length} categories checked${errors ? `, ${errors} problem(s)` : ', all valid'}.`);
process.exit(errors ? 1 : 0);
