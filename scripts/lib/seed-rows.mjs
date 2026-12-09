// The catalogue rows of database/seed.sql and of migrations 001-003, as
// entries for seed-sql.mjs: { table, row, group: 'catalogue' }, columns in the row's key order. They come from
// content/catalog/, read with the zod schemas validate-catalog.mjs uses, in the order and with the values seed.sql has
// always had. Pictures and documents carry explicit ids, counted from 1 in that order: the values AUTO_INCREMENT gave
// them on an empty table, so a migration can tell a seed row from one made in the admin. Translations carry source
// fingerprints, so every seed translation counts as current. Nothing runs on import.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { OTHER_LANGS, categorySchema, categoryTranslationSchema, productSchema, productTranslationSchema } from './catalog-schema.mjs';
import { fingerprint } from './fingerprint.mjs';
import { SEED_TIME } from './seed-sql.mjs';

/** @typedef {import('./seed-sql.mjs').SeedEntry} SeedEntry */

const ROOT = join(import.meta.dirname, '..', '..');
const CATALOG = 'content/catalog';

/** The processed catalogue pictures (scripts/catalog-images.mjs): '<slug>:<src>' -> { base, widths, width, height }. */
export const IMAGES_JSON = `${CATALOG}/images.json`;

/** The site-wide catalogue PDF (Products page): a document without a product, after every product's documents. */
const CATALOGUE_PDF = '/files/erglon-component-catalog.pdf';

/** The settings seed.sql starts with. The admin bumps catalog_revision with every catalogue change. */
const SETTINGS = [
  ['catalog_revision', '1'],
  ['enquiry_retention_months', '24'],
  ['translator', ''],
  ['deepl_key', ''],
  ['schema_version', '1'],
];

const json = (v) => JSON.stringify(v);

function readJson(root, rel) {
  try {
    return JSON.parse(readFileSync(join(root, rel), 'utf8'));
  } catch (e) {
    throw new Error(`${rel} can't be read: ${e.message}`);
  }
}

/** data checked with a zod schema, as validate-catalog.mjs reports it: the file, then each field and its problem. */
function checked(schema, data, rel) {
  const r = schema.safeParse(data);
  if (!r.success) throw new Error(`${rel}: ${r.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
  return r.data;
}

/** The size of public<path>, which must be a file. */
function fileBytes(root, path, rel) {
  const st = statSync(join(root, 'public', path), { throwIfNoEntry: false });
  if (!st?.isFile()) throw new Error(`${rel}: document file missing: public${path}`);
  return st.size;
}

/** The categories in sort order and the products in category, sort and slug order: the order seed.sql numbers them. */
function readCatalogue(root) {
  const rel = `${CATALOG}/categories.json`;
  const categories = checked(categorySchema.array(), readJson(root, rel), rel).sort((a, b) => a.sort - b.sort);
  const catIndex = new Map(categories.map((c, i) => [c.slug, i]));
  const products = readdirSync(join(root, CATALOG, 'products'))
    .filter((f) => /^[a-z0-9-]+\.json$/.test(f))
    .map((f) => {
      const rel = `${CATALOG}/products/${f}`;
      const p = checked(productSchema, readJson(root, rel), rel);
      if (`${p.slug}.json` !== f) throw new Error(`${rel}: slug "${p.slug}" does not match the file name`);
      if (!catIndex.has(p.category)) throw new Error(`${rel}: unknown category ${p.category}`);
      return p;
    });
  products.sort((a, b) => catIndex.get(a.category) - catIndex.get(b.category) || a.sort - b.sort || a.slug.localeCompare(b.slug));
  return { categories, products };
}

/** The images.json keys the catalogue needs, '<slug>:<src>' for every product picture, in seed order. */
export function catalogueImageKeys(root = ROOT) {
  return readCatalogue(root).products.flatMap((p) => p.images.map((im) => `${p.slug}:${im.src}`));
}

/** content/catalog/images.json, or {} when there is none yet. */
export function readImages(root = ROOT) {
  return existsSync(join(root, IMAGES_JSON)) ? readJson(root, IMAGES_JSON) : {};
}

/**
 * The catalogue rows, as seed-sql.mjs entries (group 'catalogue') in the order seed.sql writes them: the settings,
 * the categories, their translations by language, the products, then each product's pictures, documents and related
 * products, the catalogue PDF, and the product translations by product and language. `images` is images.json (or
 * what buildCatalogImages returns); a product picture it lacks throws. root is the project folder, with
 * content/catalog/ and public/ in it.
 *
 * @param {{ images: Record<string, { base: string, widths: number[], width: number, height: number }>, root?: string }} options
 * @returns {{ entries: SeedEntry[], stats: { categories: number, products: number, productTranslations: number } }}
 */
export function catalogueRows({ images, root = ROOT }) {
  const { categories, products } = readCatalogue(root);
  const entries = [];
  const add = (table, row) => entries.push({ table, row, group: 'catalogue' });

  for (const [name, value] of SETTINGS) add('settings', { name, value });

  const catId = new Map();
  categories.forEach((c, i) => {
    const id = i + 1;
    catId.set(c.slug, id);
    add('categories', {
      id, slug: c.slug, name: c.name, intro_md: c.intro_md, more_md: c.more_md, note_path: c.note_path, sort_order: c.sort, is_visible: 1,
      revision: 1, created_at: SEED_TIME, updated_at: SEED_TIME,
    });
  });
  for (const lang of OTHER_LANGS) {
    const rel = `${CATALOG}/categories.${lang}.json`;
    if (!existsSync(join(root, rel))) continue;
    const tr = checked(categoryTranslationSchema, readJson(root, rel), rel);
    for (const c of categories) {
      const t = tr[c.slug];
      if (!t) continue;
      const hashes = {};
      const origins = {};
      for (const k of ['name', 'intro_md', 'more_md']) {
        if (t[k] === undefined || t[k] === null) continue;
        hashes[k] = fingerprint(k, c[k]);
        origins[k] = 'seed';
      }
      add('category_translations', {
        category_id: catId.get(c.slug), locale: lang, name: t.name ?? null, intro_md: t.intro_md ?? null, more_md: t.more_md ?? null,
        source_hashes: json(hashes), origins: json(origins), updated_at: SEED_TIME,
      });
    }
  }

  const prodId = new Map(products.map((p, i) => [p.slug, i + 1]));
  for (const p of products) {
    add('products', {
      id: prodId.get(p.slug), slug: p.slug, category_id: catId.get(p.category), status: p.status, name: p.name, sku: p.sku, summary: p.summary,
      description_md: p.description_md, highlights: json(p.highlights), specs: json(p.specs), spec_tables: json(p.tables),
      video_url: p.video_url, fov_h: p.fov?.h ?? null, fov_v: p.fov?.v ?? null, sort_order: p.sort, revision: 1,
      published_at: p.status === 'published' ? SEED_TIME : null, deleted_at: null, created_at: SEED_TIME, updated_at: SEED_TIME,
    });
  }

  // A product's translation file per language: as read, and as the schema gives it back. Picture alts and document
  // titles have always come from the file as read (the schema trims), the translated fields from the schema's copy.
  const trFiles = new Map();
  const productTr = (p, lang) => {
    const rel = `${CATALOG}/products/${p.slug}.${lang}.json`;
    if (!trFiles.has(rel)) {
      let file = null;
      if (existsSync(join(root, rel))) {
        const raw = readJson(root, rel);
        file = { raw, data: checked(productTranslationSchema, raw, rel) };
      }
      trFiles.set(rel, file);
    }
    return trFiles.get(rel);
  };

  let imageId = 0;
  let documentId = 0;
  for (const p of products) {
    const id = prodId.get(p.slug);
    p.images.forEach((im, i) => {
      const m = images[`${p.slug}:${im.src}`];
      if (!m) throw new Error(`no processed image for ${p.slug} ${im.src}`);
      const altI18n = {};
      for (const lang of OTHER_LANGS) {
        const alt = productTr(p, lang)?.raw.image_alts?.[i];
        if (alt) altI18n[lang] = alt;
      }
      add('product_images', {
        id: ++imageId, product_id: id, path_base: m.base, ext: 'webp', widths: json(m.widths), width: m.width, height: m.height, alt: im.alt,
        alt_i18n: Object.keys(altI18n).length ? json(altI18n) : null, sort_order: i, is_primary: i === 0 ? 1 : 0, origin: 'seed', created_at: SEED_TIME,
      });
    });
    p.documents.forEach((d, i) => {
      const titleI18n = {};
      for (const lang of OTHER_LANGS) {
        const title = productTr(p, lang)?.raw.document_titles?.[i];
        if (title) titleI18n[lang] = title;
      }
      add('product_documents', {
        id: ++documentId, product_id: id, title: d.title, title_i18n: Object.keys(titleI18n).length ? json(titleI18n) : null, kind: d.kind,
        access: d.access, file_path: d.file, file_bytes: d.file ? fileBytes(root, d.file, `${CATALOG}/products/${p.slug}.json`) : null,
        sort_order: i, origin: 'seed', created_at: SEED_TIME,
      });
    });
    p.related.forEach((r, i) => {
      if (!prodId.has(r)) throw new Error(`${CATALOG}/products/${p.slug}.json: related product ${r} does not exist`);
      add('product_related', { product_id: id, related_id: prodId.get(r), sort_order: i });
    });
  }
  add('product_documents', {
    id: ++documentId, product_id: null, title: 'Erglon Component Catalog', title_i18n: null, kind: 'catalog', access: 'public',
    file_path: CATALOGUE_PDF, file_bytes: fileBytes(root, CATALOGUE_PDF, 'the catalogue PDF'), sort_order: 0, origin: 'seed', created_at: SEED_TIME,
  });

  let productTranslations = 0;
  for (const p of products) {
    for (const lang of OTHER_LANGS) {
      const t = productTr(p, lang)?.data;
      if (!t) continue;
      const en = { name: p.name, summary: p.summary, description_md: p.description_md, highlights: p.highlights, specs: p.specs, spec_tables: p.tables };
      const tr = { name: t.name, summary: t.summary, description_md: t.description_md, highlights: t.highlights, specs: t.specs, spec_tables: t.tables };
      const hashes = {};
      const origins = {};
      for (const k of Object.keys(tr)) {
        if (tr[k] === undefined || tr[k] === null) continue;
        hashes[k] = fingerprint(k, en[k]);
        origins[k] = 'seed';
      }
      add('product_translations', {
        product_id: prodId.get(p.slug), locale: lang, name: tr.name ?? null, summary: tr.summary ?? null, description_md: tr.description_md ?? null,
        highlights: tr.highlights ? json(tr.highlights) : null, specs: tr.specs ? json(tr.specs) : null, spec_tables: tr.spec_tables ? json(tr.spec_tables) : null,
        source_hashes: json(hashes), origins: json(origins), updated_at: SEED_TIME,
      });
      productTranslations++;
    }
  }

  return { entries, stats: { categories: categories.length, products: products.length, productTranslations } };
}
