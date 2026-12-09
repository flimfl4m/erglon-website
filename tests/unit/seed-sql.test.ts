import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  IDENTITY,
  LOCK_FILE,
  MIGRATION_NAME,
  MIGRATION_PLAN,
  SEED_TIME,
  STATEMENT_MAX_BYTES,
  appendLock,
  batchProblem,
  bumpRevision,
  insertGuarded,
  insertValues,
  measure,
  readLock,
  renderGroup,
  renderSeed,
  sqlLiteral,
  type PlanFile,
  type SeedEntry,
  type SeedGroup,
  type SeedValue,
} from '../../scripts/lib/seed-sql.mjs';
import { fitsOneBatch, isDataOnly, schemaTables, textStatements } from '../../scripts/lib/sitedb.mjs';

// The SQL of database/seed.sql and the generated migrations. The statement forms are the db spec's (4.2-4.5, 5.2);
// the files are read back with the port of the controller's splitter, as Set up and Apply read them.

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SCHEMA = readFileSync(join(ROOT, 'database/schema.sql'), 'utf8');
const TMP = mkdtempSync(join(tmpdir(), 'erglon-seed-sql-'));
afterAll(() => rmSync(TMP, { recursive: true, force: true }));

type Row = Record<string, SeedValue>;
const T = SEED_TIME;
const cat = (table: string, row: Row): SeedEntry => ({ table, row, group: 'catalogue' });
const news = (table: string, row: Row): SeedEntry => ({ table, row, group: 'news' });

function planFile(name: string): PlanFile {
  const f = MIGRATION_PLAN.find((p) => p.name === name);
  if (!f) throw new Error('no plan file ' + name);
  return f;
}

function fileOf(files: Map<string, string>, name: string): string {
  const text = files.get(name);
  if (text === undefined) throw new Error('not rendered: ' + name);
  return text;
}

const bytes = (statements: string[]) => statements.reduce((n, s) => n + Buffer.byteLength(s), 0);
const FROZEN = '-- Frozen in database/migrations.lock: never edit or regenerate it; put a later change in a new numbered file.';
const RERUN = '-- Runs again safely: each INSERT skips a row that is already there and stops on a clash with a different row.';
const CATALOG_BUMP = "UPDATE settings SET value = CAST(CAST(value AS UNSIGNED) + 1 AS CHAR) WHERE name = 'catalog_revision' AND value REGEXP '^[0-9]{1,18}$'";
const NEWS_BUMP = "UPDATE settings SET value = CAST(CAST(value AS UNSIGNED) + 1 AS CHAR) WHERE name = 'news_revision' AND value REGEXP '^[0-9]{1,18}$'";

// gen-seed.mjs's literal up to v1.0.0, kept here to prove the seed's bytes are unchanged.
const oldQ = (v: SeedValue | undefined) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  return "'" + String(v).replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/\0/g, '') + "'";
};

describe('sqlLiteral', () => {
  it('writes NULL, numbers and booleans', () => {
    expect(sqlLiteral(null)).toBe('NULL');
    expect(sqlLiteral(undefined)).toBe('NULL');
    expect(sqlLiteral(NaN)).toBe('NULL');
    expect(sqlLiteral(Infinity)).toBe('NULL');
    expect(sqlLiteral(0)).toBe('0');
    expect(sqlLiteral(24.5)).toBe('24.5');
    expect(sqlLiteral(-3)).toBe('-3');
    expect(sqlLiteral(true)).toBe('1');
    expect(sqlLiteral(false)).toBe('0');
  });

  it('doubles quotes and leaves everything else as it is', () => {
    expect(sqlLiteral("it's")).toBe("'it''s'");
    expect(sqlLiteral('')).toBe("''");
    expect(sqlLiteral('Доставка; 🚀\n-- not a comment # nor this /* */ "x" `y`')).toBe("'Доставка; 🚀\n-- not a comment # nor this /* */ \"x\" `y`'");
  });

  it('writes a string with a backslash as a utf8mb4 hex literal', () => {
    expect(sqlLiteral('a\\b')).toBe("_utf8mb4 X'615C62'");
    expect(sqlLiteral("я\\'🚀")).toBe("_utf8mb4 X'D18F5C27F09F9A80'");
  });

  it('drops NUL and refuses a carriage return', () => {
    expect(sqlLiteral('a\0b')).toBe("'ab'");
    expect(sqlLiteral('\0\\')).toBe("_utf8mb4 X'5C'");
    expect(() => sqlLiteral('line one\r\nline two')).toThrow('a carriage return in a seed value: line one');
  });

  it('gives the bytes of the old literal for every value without a backslash', () => {
    const values: (SeedValue | undefined)[] = [null, undefined, 0, 7, 24.5, -1.25, 1e21, NaN, true, false, '', "''", "it's", 'NUL\0 here', '"Ерглон" ЕООД', '🚀 emoji', 'line\nbreak\ttab', '{"a":"b\'c"}', '%_ wildcards'];
    for (const v of values) expect(sqlLiteral(v), String(v)).toBe(oldQ(v));
  });
});

describe('insertValues', () => {
  it("writes seed.sql's INSERT … VALUES, without the ';'", () => {
    expect(insertValues('settings', { name: 'catalog_revision', value: '1' })).toBe("INSERT INTO settings (name, value) VALUES ('catalog_revision', '1')");
    expect(insertValues('product_documents', { product_id: null, title: "Bob's sheet", file_bytes: 3819429, is_primary: true })).toBe(
      "INSERT INTO product_documents (product_id, title, file_bytes, is_primary) VALUES (NULL, 'Bob''s sheet', 3819429, 1)",
    );
  });

  it('refuses names that are not plain SQL names, and a row with no columns', () => {
    expect(() => insertValues('news posts', { id: 1 })).toThrow('not a plain table name: "news posts"');
    expect(() => insertValues('news_posts', { coverAlt: 'x' })).toThrow('news_posts: not a plain column name: "coverAlt"');
    expect(() => insertValues('news_posts', { 'id) VALUES (1); DROP TABLE x; --': 1 })).toThrow('news_posts: not a plain column name');
    expect(() => insertValues('settings', {})).toThrow('a settings row with no columns');
  });

  it('names the column of a value it refuses', () => {
    expect(() => insertValues('news_posts', { id: 1, title: 'a\rb' })).toThrow('news_posts.title: a carriage return in a seed value');
  });
});

describe('insertGuarded', () => {
  it('writes the examples of the db spec (4.4) exactly', () => {
    expect(insertGuarded('settings', { name: 'catalog_revision', value: '1' })).toBe(
      "INSERT INTO settings (name, value) SELECT 'catalog_revision', '1' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM settings WHERE name = 'catalog_revision')",
    );
    expect(
      insertGuarded('categories', {
        id: 1,
        slug: 'thermal-cores',
        name: 'Thermal Cores & Components',
        intro_md: '…',
        more_md: null,
        note_path: null,
        sort_order: 10,
        is_visible: 1,
        revision: 1,
        created_at: T,
        updated_at: T,
      }),
    ).toBe(
      "INSERT INTO categories (id, slug, name, intro_md, more_md, note_path, sort_order, is_visible, revision, created_at, updated_at) SELECT 1, 'thermal-cores', 'Thermal Cores & Components', '…', NULL, NULL, 10, 1, 1, '2026-12-02 00:00:00', '2026-12-02 00:00:00' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM categories WHERE id = 1 AND slug = 'thermal-cores')",
    );
    expect(
      insertGuarded('product_images', {
        id: 1,
        product_id: 1,
        path_base: '/assets/catalog/truvision-640-pro/…',
        ext: 'webp',
        widths: '[480,800]',
        width: 800,
        height: 800,
        alt: '…',
        alt_i18n: '{"fr":"…"}',
        sort_order: 0,
        is_primary: 1,
        origin: 'seed',
        created_at: T,
      }),
    ).toBe(
      "INSERT INTO product_images (id, product_id, path_base, ext, widths, width, height, alt, alt_i18n, sort_order, is_primary, origin, created_at) SELECT 1, 1, '/assets/catalog/truvision-640-pro/…', 'webp', '[480,800]', 800, 800, '…', '{\"fr\":\"…\"}', 0, 1, 'seed', '2026-12-02 00:00:00' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM product_images WHERE id = 1 AND product_id = 1 AND path_base = '/assets/catalog/truvision-640-pro/…')",
    );
    expect(
      insertGuarded('product_documents', {
        id: 31,
        product_id: null,
        title: 'Erglon Component Catalog',
        title_i18n: null,
        kind: 'catalog',
        access: 'public',
        file_path: '/files/erglon-component-catalog.pdf',
        file_bytes: 3819429,
        sort_order: 0,
        origin: 'seed',
        created_at: T,
      }),
    ).toBe(
      "INSERT INTO product_documents (id, product_id, title, title_i18n, kind, access, file_path, file_bytes, sort_order, origin, created_at) SELECT 31, NULL, 'Erglon Component Catalog', NULL, 'catalog', 'public', '/files/erglon-component-catalog.pdf', 3819429, 0, 'seed', '2026-12-02 00:00:00' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM product_documents WHERE id = 31 AND product_id IS NULL AND title = 'Erglon Component Catalog')",
    );
    expect(
      insertGuarded('news_posts', {
        id: 19,
        slug: 'dostavka-na-senzori',
        source_lang: 'bg',
        status: 'published',
        official: 1,
        post_date: '2026-02-24',
        published_at: '2026-02-24 16:49:25',
        title: '…',
        excerpt: '…',
        description: null,
        cover_image_id: 16,
        cover_alt: '…',
        body_md: '…',
        revision: 1,
        deleted_at: null,
        created_by: null,
        updated_by: null,
        created_at: T,
        updated_at: T,
      }),
    ).toBe(
      "INSERT INTO news_posts (id, slug, source_lang, status, official, post_date, published_at, title, excerpt, description, cover_image_id, cover_alt, body_md, revision, deleted_at, created_by, updated_by, created_at, updated_at) SELECT 19, 'dostavka-na-senzori', 'bg', 'published', 1, '2026-02-24', '2026-02-24 16:49:25', '…', '…', NULL, 16, '…', '…', 1, NULL, NULL, NULL, '2026-12-02 00:00:00', '2026-12-02 00:00:00' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM news_posts WHERE id = 19 AND slug = 'dostavka-na-senzori')",
    );
    expect(
      insertGuarded('news_images', {
        id: 16,
        post_id: 19,
        path_base: '/files/news/dostavka-na-senzori/cover',
        ext: 'webp',
        widths: '',
        width: 1198,
        height: 629,
        sort_order: 0,
        origin: 'seed',
        created_at: T,
      }),
    ).toBe(
      "INSERT INTO news_images (id, post_id, path_base, ext, widths, width, height, sort_order, origin, created_at) SELECT 16, 19, '/files/news/dostavka-na-senzori/cover', 'webp', '', 1198, 629, 0, 'seed', '2026-12-02 00:00:00' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM news_images WHERE id = 16 AND post_id = 19 AND path_base = '/files/news/dostavka-na-senzori/cover')",
    );
    expect(
      insertGuarded('news_attachments', {
        id: 69,
        post_id: 19,
        label: '…',
        label_i18n: '{"en":"…","fr":"…","de":"…","uk":"…","it":"…","es":"…"}',
        file_path: '/files/news/dostavka-na-senzori/….pdf',
        ext: 'pdf',
        file_bytes: 123456,
        sort_order: 0,
        origin: 'seed',
        created_at: T,
      }),
    ).toBe(
      "INSERT INTO news_attachments (id, post_id, label, label_i18n, file_path, ext, file_bytes, sort_order, origin, created_at) SELECT 69, 19, '…', '{\"en\":\"…\",\"fr\":\"…\",\"de\":\"…\",\"uk\":\"…\",\"it\":\"…\",\"es\":\"…\"}', '/files/news/dostavka-na-senzori/….pdf', 'pdf', 123456, 0, 'seed', '2026-12-02 00:00:00' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM news_attachments WHERE id = 69 AND post_id = 19 AND file_path = '/files/news/dostavka-na-senzori/….pdf')",
    );
    expect(
      insertGuarded('news_translations', {
        post_id: 19,
        locale: 'en',
        title: '…',
        excerpt: '…',
        description: null,
        cover_alt: '…',
        body_md: '…',
        source_hashes: '{"title":"…","excerpt":"…","cover_alt":"…","body_md":"…"}',
        origins: '{"title":"seed","excerpt":"seed","cover_alt":"seed","body_md":"seed"}',
        updated_by: null,
        updated_at: T,
      }),
    ).toBe(
      "INSERT INTO news_translations (post_id, locale, title, excerpt, description, cover_alt, body_md, source_hashes, origins, updated_by, updated_at) SELECT 19, 'en', '…', '…', NULL, '…', '…', '{\"title\":\"…\",\"excerpt\":\"…\",\"cover_alt\":\"…\",\"body_md\":\"…\"}', '{\"title\":\"seed\",\"excerpt\":\"seed\",\"cover_alt\":\"seed\",\"body_md\":\"seed\"}', NULL, '2026-12-02 00:00:00' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM news_translations WHERE post_id = 19 AND locale = 'en')",
    );
  });

  it('refuses an identity value with a backslash, a carriage return or a character above U+FFFF', () => {
    const msg = (where: string) => `${where} is part of the row's identity, so it can't hold a backslash, a carriage return or a character above U+FFFF (an emoji)`;
    expect(() => insertGuarded('product_documents', { id: 1, product_id: 1, title: 'C:\\sheets' })).toThrow(msg('product_documents.title'));
    expect(() => insertGuarded('categories', { id: 1, slug: 'a\rb' })).toThrow(msg('categories.slug'));
    expect(() => insertGuarded('news_attachments', { id: 1, post_id: 1, file_path: '/files/news/x/🚀.pdf' })).toThrow(msg('news_attachments.file_path'));
    expect(() => insertGuarded('categories', { id: NaN, slug: 'x' })).toThrow("categories.id is part of the row's identity and isn't a finite number: NaN");
  });

  it('allows backslashes and emoji outside the identity', () => {
    expect(insertGuarded('product_documents', { id: 2, product_id: 1, title: 'Sheet', title_i18n: 'a\\b', kind: '🚀' })).toBe(
      "INSERT INTO product_documents (id, product_id, title, title_i18n, kind) SELECT 2, 1, 'Sheet', _utf8mb4 X'615C62', '🚀' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM product_documents WHERE id = 2 AND product_id = 1 AND title = 'Sheet')",
    );
  });

  it('refuses a row without its identity columns, and a table without an identity', () => {
    expect(() => insertGuarded('product_images', { product_id: 1, path_base: '/x' })).toThrow('product_images: the row has no id, which is part of its identity (id, product_id, path_base)');
    expect(() => insertGuarded('widgets', { id: 1 })).toThrow('widgets has no identity: add its keys to IDENTITY in scripts/lib/seed-sql.mjs');
    expect(() => insertGuarded('settings', { name: 'x' }, [])).toThrow('settings has no identity');
  });

  it('takes another identity when one is given', () => {
    expect(insertGuarded('widgets', { id: 7, code: "o'k" }, ['code'])).toBe(
      "INSERT INTO widgets (id, code) SELECT 7, 'o''k' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM widgets WHERE code = 'o''k')",
    );
  });
});

describe('bumpRevision', () => {
  it('adds 1 only to a numeric value (db spec 4.5)', () => {
    expect(bumpRevision('catalog_revision')).toBe(CATALOG_BUMP);
    expect(bumpRevision('news_revision')).toBe(NEWS_BUMP);
    expect(() => bumpRevision('schema_version' as never)).toThrow("bumpRevision: schema_version isn't catalog_revision or news_revision");
  });
});

describe('IDENTITY', () => {
  it("is each table's primary key, unique keys and natural key (db spec 4.4)", () => {
    expect(IDENTITY).toEqual({
      settings: ['name'],
      categories: ['id', 'slug'],
      category_translations: ['category_id', 'locale'],
      products: ['id', 'slug'],
      product_images: ['id', 'product_id', 'path_base'],
      product_documents: ['id', 'product_id', 'title'],
      product_related: ['product_id', 'related_id'],
      product_translations: ['product_id', 'locale'],
      news_posts: ['id', 'slug'],
      news_images: ['id', 'post_id', 'path_base'],
      news_attachments: ['id', 'post_id', 'file_path'],
      news_slug_redirects: ['old_slug', 'post_id'],
      news_translations: ['post_id', 'locale'],
    });
    expect(Object.isFrozen(IDENTITY)).toBe(true);
    expect(Object.isFrozen(IDENTITY.products)).toBe(true);
  });
});

describe('MIGRATION_PLAN', () => {
  const names = MIGRATION_PLAN.map((f) => f.name);

  it('names the twelve files, numbered from 001 in the controller order', () => {
    expect(names).toEqual([
      '001_catalogue.sql',
      '002_catalogue_translations_fr_de_uk.sql',
      '003_catalogue_translations_it_es_bg.sql',
      '004_news_tables.sql',
      '005_news_posts.sql',
      '006_news_translations_en.sql',
      '007_news_translations_fr.sql',
      '008_news_translations_de.sql',
      '009_news_translations_uk.sql',
      '010_news_translations_it.sql',
      '011_news_translations_es.sql',
      '012_news_translations_bg.sql',
    ]);
    expect([...names].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))).toEqual(names);
    names.forEach((n, i) => {
      expect(n).toMatch(MIGRATION_NAME);
      expect(n.slice(0, 4)).toBe(String(i + 1).padStart(3, '0') + '_');
    });
    expect(MIGRATION_PLAN.map((f) => f.group)).toEqual([...Array(3).fill('catalogue'), ...Array(9).fill('news')]);
    expect(Object.isFrozen(MIGRATION_PLAN)).toBe(true);
    expect(Object.isFrozen(MIGRATION_PLAN[0].tables)).toBe(true);
  });

  it('bumps catalog_revision at the end of 003 and news_revision at the end of 012, nowhere else', () => {
    expect(MIGRATION_PLAN.filter((f) => f.bump).map((f) => [f.name, f.bump])).toEqual([
      ['003_catalogue_translations_it_es_bg.sql', 'catalog_revision'],
      ['012_news_translations_bg.sql', 'news_revision'],
    ]);
  });

  it('gives each translation language a file: catalogue fr-de-uk and it-es-bg, news one language each', () => {
    expect(MIGRATION_PLAN.filter((f) => f.locales).map((f) => f.locales)).toEqual([['fr', 'de', 'uk'], ['it', 'es', 'bg'], ['en'], ['fr'], ['de'], ['uk'], ['it'], ['es'], ['bg']]);
    for (const f of MIGRATION_PLAN.filter((p) => p.locales)) expect(f.tables).toEqual(f.group === 'news' ? ['news_translations'] : ['product_translations']);
  });

  it("has one DDL file, 004, with schema.sql's five news tables in schema order", () => {
    expect(MIGRATION_PLAN.filter((f) => f.kind === 'ddl').map((f) => f.name)).toEqual(['004_news_tables.sql']);
    expect(planFile('004_news_tables.sql').tables).toEqual(schemaTables(SCHEMA).filter((t) => t.startsWith('news_')));
  });

  it('names only tables schema.sql creates, and data files only tables with an identity', () => {
    const tables = new Set(schemaTables(SCHEMA));
    for (const f of MIGRATION_PLAN) {
      for (const t of f.tables) {
        expect(tables.has(t), `${f.name}: ${t}`).toBe(true);
        if (f.kind === 'data') expect(IDENTITY[t], `${f.name}: ${t}`).toBeDefined();
      }
    }
  });
});

describe('MIGRATION_NAME', () => {
  it('is a three-digit number, then lowercase words joined by _', () => {
    for (const ok of ['001_catalogue.sql', '012_news_translations_bg.sql', '013_fix_2.sql']) expect(ok).toMatch(MIGRATION_NAME);
    for (const bad of ['1_a.sql', '0001_a.sql', '001_a.SQL', '001-a.sql', '001_a_.sql', '001__a.sql', '001_A.sql', '001_a.sql.bak', '001_.sql']) expect(bad).not.toMatch(MIGRATION_NAME);
  });
});

// A small catalogue in stream order: what catalogueRows gives, cut down.
const pt = (locale: string, name: string): SeedEntry =>
  cat('product_translations', { product_id: 1, locale, name, source_hashes: '{"name":"5f…"}', origins: '{"name":"seed"}', updated_at: T });
const TRANSLATIONS = [
  pt('fr', 'Cœur thermique 640'),
  pt('de', 'Wärmekern 640'),
  pt('uk', 'Тепловий модуль 640'),
  pt('it', 'Nucleo termico 640'),
  pt('es', 'Núcleo térmico 640'),
  pt('bg', 'Термично ядро 640'),
];
const CATALOGUE: SeedEntry[] = [
  cat('settings', { name: 'catalog_revision', value: '1' }),
  cat('settings', { name: 'translator', value: '' }),
  cat('categories', { id: 1, slug: 'thermal-cores', name: 'Thermal Cores & Components', intro_md: "Small; light.\n\n- it's cool\n-- not a comment", more_md: null, note_path: null, sort_order: 10, is_visible: 1, revision: 1, created_at: T, updated_at: T }),
  cat('category_translations', { category_id: 1, locale: 'fr', name: 'Cœurs thermiques', intro_md: null, more_md: null, source_hashes: '{"name":"…"}', origins: '{"name":"seed"}', updated_at: T }),
  cat('products', { id: 1, slug: 'core-640', category_id: 1, status: 'published', name: 'Core 640', summary: 'A core.', fov_h: 24.5, sort_order: 10, revision: 1, published_at: T, created_at: T, updated_at: T }),
  cat('products', { id: 2, slug: 'core-384', category_id: 1, status: 'draft', name: 'Core 384', summary: '', fov_h: null, sort_order: 20, revision: 1, published_at: null, created_at: T, updated_at: T }),
  cat('product_images', { id: 1, product_id: 1, path_base: '/assets/catalog/core-640/front.0a1b2c3d', ext: 'webp', widths: '[480,800]', width: 800, height: 800, alt: 'Front', alt_i18n: null, sort_order: 0, is_primary: 1, origin: 'seed', created_at: T }),
  cat('product_documents', { id: 1, product_id: 1, title: 'Datasheet', title_i18n: '{"fr":"Fiche technique"}', kind: 'datasheet', access: 'request', file_path: null, file_bytes: null, sort_order: 0, origin: 'seed', created_at: T }),
  cat('product_related', { product_id: 1, related_id: 2, sort_order: 0 }),
  cat('product_documents', { id: 2, product_id: null, title: 'Erglon Component Catalog', title_i18n: null, kind: 'catalog', access: 'public', file_path: '/files/erglon-component-catalog.pdf', file_bytes: 3819429, sort_order: 0, origin: 'seed', created_at: T }),
  ...TRANSLATIONS,
];

describe('renderGroup: the catalogue', () => {
  const files = renderGroup('catalogue', CATALOGUE, SCHEMA);

  it('writes 001-003 in plan order', () => {
    expect([...files.keys()]).toEqual(['001_catalogue.sql', '002_catalogue_translations_fr_de_uk.sql', '003_catalogue_translations_it_es_bg.sql']);
  });

  it('writes the header, then one guarded statement per line, the bump last (003)', () => {
    expect(fileOf(files, '003_catalogue_translations_it_es_bg.sql')).toBe(
      [
        '-- 003_catalogue_translations_it_es_bg.sql: catalogue translations it, es, bg, then catalog_revision + 1 (4 statements). Generated by npm run seed -- --migrations from content/catalog/.',
        FROZEN,
        RERUN,
        "INSERT INTO product_translations (product_id, locale, name, source_hashes, origins, updated_at) SELECT 1, 'it', 'Nucleo termico 640', '{\"name\":\"5f…\"}', '{\"name\":\"seed\"}', '2026-12-02 00:00:00' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM product_translations WHERE product_id = 1 AND locale = 'it');",
        "INSERT INTO product_translations (product_id, locale, name, source_hashes, origins, updated_at) SELECT 1, 'es', 'Núcleo térmico 640', '{\"name\":\"5f…\"}', '{\"name\":\"seed\"}', '2026-12-02 00:00:00' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM product_translations WHERE product_id = 1 AND locale = 'es');",
        "INSERT INTO product_translations (product_id, locale, name, source_hashes, origins, updated_at) SELECT 1, 'bg', 'Термично ядро 640', '{\"name\":\"5f…\"}', '{\"name\":\"seed\"}', '2026-12-02 00:00:00' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM product_translations WHERE product_id = 1 AND locale = 'bg');",
        CATALOG_BUMP + ';',
        '',
      ].join('\n'),
    );
  });

  it('takes the rows of each file in stream order, every row once, and the splitter reads them back as written', () => {
    const expected: Record<string, string[]> = {
      '001_catalogue.sql': CATALOGUE.slice(0, 10).map((e) => insertGuarded(e.table, e.row)),
      '002_catalogue_translations_fr_de_uk.sql': TRANSLATIONS.slice(0, 3).map((e) => insertGuarded(e.table, e.row)),
      '003_catalogue_translations_it_es_bg.sql': [...TRANSLATIONS.slice(3).map((e) => insertGuarded(e.table, e.row)), CATALOG_BUMP],
    };
    for (const [name, text] of files) {
      expect(textStatements(text), name).toEqual({ statements: expected[name], notes: [] });
      expect(isDataOnly(expected[name]), name).toBe(true);
      expect(fitsOneBatch(expected[name]), name).toBe(true);
      expect(text.endsWith(';\n'), name).toBe(true);
      expect(text, name).not.toContain('\r');
    }
    expect(fileOf(files, '001_catalogue.sql').split('\n').slice(0, 3)).toEqual([
      '-- 001_catalogue.sql: the catalogue: settings, categories, products, pictures, documents, related products (10 statements). Generated by npm run seed -- --migrations from content/catalog/.',
      FROZEN,
      RERUN,
    ]);
    expect(fileOf(files, '002_catalogue_translations_fr_de_uk.sql').split('\n')[0]).toBe(
      '-- 002_catalogue_translations_fr_de_uk.sql: catalogue translations fr, de, uk (3 statements). Generated by npm run seed -- --migrations from content/catalog/.',
    );
  });

  it('ignores the rows of the other group', () => {
    const mixed = [...CATALOGUE.slice(0, 2), news('settings', { name: 'news_revision', value: '1' }), ...CATALOGUE.slice(2)];
    expect(renderGroup('catalogue', mixed, SCHEMA)).toEqual(files);
  });
});

// Two posts, one per source language, each translated into the six other languages, in newsRows' stream order.
const post = (id: number, slug: string, lang: string, cover: number | null): SeedEntry =>
  news('news_posts', {
    id,
    slug,
    source_lang: lang,
    status: 'published',
    official: lang === 'bg' ? 1 : 0,
    post_date: '2025-06-01',
    published_at: '2025-06-01 09:00:00',
    title: `Post ${id}`,
    excerpt: 'Short.',
    description: null,
    cover_image_id: cover,
    cover_alt: cover ? 'A picture' : null,
    body_md: `One; two.\n\n![A picture](image:${cover ?? 0})\n\n## Heading\n\n- one\n-- not a comment\n# nor this`,
    revision: 1,
    deleted_at: null,
    created_by: null,
    updated_by: null,
    created_at: T,
    updated_at: T,
  });
const tr = (post_id: number, locale: string): SeedEntry =>
  news('news_translations', {
    post_id,
    locale,
    title: `Post ${post_id} (${locale})`,
    excerpt: 'Short…',
    description: null,
    cover_alt: null,
    body_md: 'Body 🚀;\nsecond line',
    source_hashes: '{"title":"…","excerpt":"…","body_md":"…"}',
    origins: '{"title":"seed","excerpt":"seed","body_md":"seed"}',
    updated_by: null,
    updated_at: T,
  });
const NEWS_HEAD: SeedEntry[] = [
  news('settings', { name: 'news_revision', value: '1' }),
  post(1, 'dostavka-na-senzori', 'bg', 1),
  post(2, 'drone-security-expo', 'en', null),
  news('news_images', { id: 1, post_id: 1, path_base: '/files/news/dostavka-na-senzori/cover', ext: 'webp', widths: '', width: 1198, height: 629, sort_order: 0, origin: 'seed', created_at: T }),
  news('news_attachments', {
    id: 1,
    post_id: 1,
    label: 'Приложение 1 – Договор',
    label_i18n: '{"en":"Annex 1 – Contract"}',
    file_path: '/files/news/dostavka-na-senzori/prilojenie-1.pdf',
    ext: 'pdf',
    file_bytes: 367210,
    sort_order: 0,
    origin: 'seed',
    created_at: T,
  }),
];
const NEWS_TRANSLATIONS = [tr(1, 'en'), tr(1, 'fr'), tr(2, 'fr'), tr(1, 'de'), tr(2, 'de'), tr(1, 'uk'), tr(2, 'uk'), tr(1, 'it'), tr(2, 'it'), tr(1, 'es'), tr(2, 'es'), tr(2, 'bg')];
const NEWS = [...NEWS_HEAD, ...NEWS_TRANSLATIONS];

describe('renderGroup: the news', () => {
  const files = renderGroup('news', NEWS, SCHEMA);

  it('writes 004-012 in plan order', () => {
    expect([...files.keys()]).toEqual(MIGRATION_PLAN.filter((f) => f.group === 'news').map((f) => f.name));
  });

  it("copies schema.sql's news tables into 004 with IF NOT EXISTS, keeping their line breaks", () => {
    const text = fileOf(files, '004_news_tables.sql');
    expect(text.split('\n').slice(0, 4)).toEqual([
      '-- 004_news_tables.sql: the news tables exactly as in database/schema.sql, with IF NOT EXISTS so it can run again. Generated by npm run seed -- --migrations.',
      FROZEN,
      'CREATE TABLE IF NOT EXISTS news_posts (',
      '  id INT UNSIGNED NOT NULL AUTO_INCREMENT,',
    ]);
    const { statements, notes } = textStatements(text);
    expect(notes).toEqual([]);
    const fromSchema = textStatements(SCHEMA).statements.filter((s) => /^CREATE TABLE news_\w+ \(/.test(s));
    expect(fromSchema).toHaveLength(5);
    expect(statements).toEqual(fromSchema.map((s) => s.replace(/^CREATE TABLE /, 'CREATE TABLE IF NOT EXISTS ')));
    expect(text).toBe(text.split('\n').slice(0, 2).join('\n') + '\n' + statements.map((s) => s + ';\n').join(''));
    expect(isDataOnly(statements)).toBe(false);
  });

  it('puts the news_revision setting, posts, pictures and attachments into 005', () => {
    const text = fileOf(files, '005_news_posts.sql');
    expect(text.split('\n').slice(0, 3)).toEqual([
      '-- 005_news_posts.sql: news posts, pictures, attachments and the news_revision setting (5 statements). Generated by npm run seed -- --migrations from content/news/.',
      FROZEN,
      RERUN,
    ]);
    expect(textStatements(text).statements).toEqual(NEWS_HEAD.map((e) => insertGuarded(e.table, e.row)));
  });

  it('writes one language per translation file, and bumps news_revision after the last', () => {
    const langs = ['en', 'fr', 'de', 'uk', 'it', 'es', 'bg'];
    langs.forEach((lang, i) => {
      const name = `0${String(6 + i).padStart(2, '0')}_news_translations_${lang}.sql`;
      const rows = NEWS_TRANSLATIONS.filter((e) => e.row.locale === lang).map((e) => insertGuarded(e.table, e.row));
      const statements = lang === 'bg' ? [...rows, NEWS_BUMP] : rows;
      const text = fileOf(files, name);
      expect(text.split('\n')[0], name).toBe(
        `-- ${name}: news translations ${lang}${lang === 'bg' ? ', then news_revision + 1' : ''} (${statements.length} statements). Generated by npm run seed -- --migrations from content/news/.`,
      );
      expect(textStatements(text), name).toEqual({ statements, notes: [] });
    });
    expect(fileOf(files, '012_news_translations_bg.sql').endsWith(NEWS_BUMP + ';\n')).toBe(true);
    // Four-byte characters reach the file as they are.
    expect(fileOf(files, '007_news_translations_fr.sql')).toContain("'Body 🚀;\nsecond line'");
  });

  it('refuses a schema.sql without the news tables', () => {
    const v1 = SCHEMA.slice(0, SCHEMA.indexOf('-- News'));
    expect(() => renderGroup('news', NEWS, v1)).toThrow(
      '004_news_tables.sql: database/schema.sql has no CREATE TABLE news_posts, news_translations, news_images, news_attachments, news_slug_redirects',
    );
  });
});

describe('renderGroup: what it refuses', () => {
  it('a row that no file takes', () => {
    expect(() => renderGroup('catalogue', [...CATALOGUE, pt('en', 'Core 640')], SCHEMA)).toThrow(
      'product_translations (product_id 1, locale en) is in no catalogue migration file: MIGRATION_PLAN has no file for it',
    );
    expect(() => renderGroup('catalogue', [...CATALOGUE, cat('widgets', { id: 1 })], SCHEMA)).toThrow('widgets (id 1) is in no catalogue migration file');
    expect(() => renderGroup('news', [...NEWS, tr(1, 'bg'), news('products', { id: 1, slug: 'x' })], SCHEMA)).toThrow('products (id 1, slug x) is in no news migration file');
  });

  it('a column schema.sql does not have', () => {
    const bad = CATALOGUE.map((e) => (e.table === 'products' && e.row.id === 1 ? cat('products', { ...e.row, colour: 'grey' }) : e));
    expect(() => renderGroup('catalogue', bad, SCHEMA)).toThrow('001_catalogue.sql: products has no column colour in database/schema.sql (products (id 1, slug core-640))');
  });

  it('a file with no rows', () => {
    expect(() => renderGroup('catalogue', CATALOGUE.slice(0, -3), SCHEMA)).toThrow(
      '003_catalogue_translations_it_es_bg.sql would hold no rows: the catalogue entries have none for product_translations in it, es, bg',
    );
    expect(() => renderGroup('news', NEWS.filter((e) => e.row.locale !== 'en'), SCHEMA)).toThrow('006_news_translations_en.sql would hold no rows');
  });

  it('an unknown group', () => {
    expect(() => renderGroup('products' as SeedGroup, CATALOGUE, SCHEMA)).toThrow('renderGroup: no migration group "products" (catalogue or news)');
    const odd = { table: 'settings', row: { name: 'x', value: '1' }, group: 'products' } as unknown as SeedEntry;
    expect(() => renderGroup('catalogue', [...CATALOGUE, odd], SCHEMA)).toThrow('settings (name x) has the group "products": catalogue or news');
  });

  it('a data file over one controller batch: 379 statements', () => {
    const settings = (n: number) => Array.from({ length: n }, (_, k) => cat('settings', { name: `s${String(k).padStart(3, '0')}`, value: 'x' }));
    const fits = renderGroup('catalogue', [...settings(378), pt('fr', 'a'), pt('it', 'b')], SCHEMA);
    expect(measure(fileOf(fits, '001_catalogue.sql'))).toMatchObject({ statements: 378, fits: true });
    const rows = settings(379);
    const b = bytes(rows.map((e) => insertGuarded(e.table, e.row)));
    expect(() => renderGroup('catalogue', [...rows, pt('fr', 'a'), pt('it', 'b')], SCHEMA)).toThrow(
      `001_catalogue.sql: 379 statements, ${b.toLocaleString('en-US')} bytes: more than one controller batch (378 statements, 409,600 bytes)`,
    );
  });

  it('a data file over one controller batch: 409,600 bytes', () => {
    const big = [pt('fr', 'я'.repeat(102400)), pt('de', 'я'.repeat(102400))];
    const statements = big.map((e) => insertGuarded(e.table, e.row));
    expect(bytes(statements)).toBeGreaterThanOrEqual(409600);
    expect(() => renderGroup('catalogue', [...CATALOGUE.slice(0, 10), ...big, pt('it', 'b')], SCHEMA)).toThrow(
      `002_catalogue_translations_fr_de_uk.sql: 2 statements, ${bytes(statements).toLocaleString('en-US')} bytes: more than one controller batch (378 statements, 409,600 bytes)`,
    );
  });

  it('a value the controller would change, and a schema.sql with CRLF line ends', () => {
    // prepareStatements takes DEFINER=user@host off a statement wherever it stands, even inside a quoted value.
    const definer = CATALOGUE.map((e) => (e.table === 'categories' ? cat('categories', { ...e.row, intro_md: 'Views run as DEFINER=admin@localhost here.' }) : e));
    expect(() => renderGroup('catalogue', definer, SCHEMA)).toThrow('001_catalogue.sql: the controller would change it: Took DEFINER=… off 1 statement(s)');
    expect(() => renderGroup('news', NEWS, SCHEMA.replace(/\n/g, '\r\n'))).toThrow('004_news_tables.sql: a carriage return (database/schema.sql must use LF line ends)');
  });

  it('a value that check:migrations would refuse: a line starting with DELIMITER, or "/*!"', () => {
    const body = (text: string) => NEWS.map((e) => (e.table === 'news_translations' && e.row.post_id === 2 && e.row.locale === 'de' ? news(e.table, { ...e.row, body_md: text }) : e));
    const msg = 'news_translations (post_id 2, locale de): a line starting with DELIMITER or a "/*!" in it, which check:migrations refuses in a migration file';
    expect(() => renderGroup('news', body('Code:\n\n```\n  DELIMITER $$\n```'), SCHEMA)).toThrow(msg);
    expect(() => renderGroup('news', body('Hints look like /*!40101 */ in MySQL.'), SCHEMA)).toThrow(msg);
    // Mid-line, or in seed.sql (Set up reads it with the splitter alone), it is only text.
    expect(() => renderGroup('news', body('The word DELIMITER mid-line is fine.'), SCHEMA)).not.toThrow();
    expect(textStatements(renderSeed(body('Code:\nDELIMITER $$\n/*! x */'))).statements).toHaveLength(1 + NEWS.length);
  });

  it('a statement over 256 KiB, naming its row', () => {
    const sized = (total: number) => {
      const row: Row = { product_id: 1, locale: 'fr', description_md: '', updated_at: T };
      const pad = total - Buffer.byteLength(insertGuarded('product_translations', row));
      return cat('product_translations', { ...row, description_md: 'x'.repeat(pad) });
    };
    expect(STATEMENT_MAX_BYTES).toBe(262144);
    const ok = renderGroup('catalogue', [...CATALOGUE.slice(0, 10), sized(262144), pt('it', 'b')], SCHEMA);
    expect(measure(fileOf(ok, '002_catalogue_translations_fr_de_uk.sql'))).toEqual({ statements: 1, bytes: 262144, largest: 262144, fits: true });
    expect(() => renderGroup('catalogue', [...CATALOGUE.slice(0, 10), sized(262145), pt('it', 'b')], SCHEMA)).toThrow(
      'product_translations (product_id 1, locale fr): one statement of 262,145 bytes, more than the 262,144 (256 KiB) a statement may hold',
    );
  });
});

describe('batchProblem', () => {
  it('is null for statements that fit one batch, and names the file, count and bytes otherwise', () => {
    expect(batchProblem('001_a.sql', ['x'.repeat(409599)])).toBeNull();
    expect(batchProblem('001_a.sql', ['x'.repeat(409600)])).toBe('001_a.sql: 1 statements, 409,600 bytes: more than one controller batch (378 statements, 409,600 bytes)');
    expect(batchProblem('002_b.sql', Array(379).fill('yy'))).toBe('002_b.sql: 379 statements, 758 bytes: more than one controller batch (378 statements, 409,600 bytes)');
  });
});

const HEADER = [
  '-- Generated by scripts/gen-seed.mjs from content/catalog/ and content/news/. Do not edit by hand: change the JSON and run npm run seed.',
  '-- Runs once, on an empty database, after schema.sql. One row per INSERT (Deploy splits on ";").',
  'SET NAMES utf8mb4;',
];

describe('renderSeed', () => {
  it('writes the header, SET NAMES and one plain INSERT per line', () => {
    expect(renderSeed([cat('settings', { name: 'catalog_revision', value: '1' }), cat('categories', { id: 1, slug: 'thermal-cores', name: "It's", sort_order: 10 })])).toBe(
      [
        ...HEADER,
        "INSERT INTO settings (name, value) VALUES ('catalog_revision', '1');",
        "INSERT INTO categories (id, slug, name, sort_order) VALUES (1, 'thermal-cores', 'It''s', 10);",
        '',
      ].join('\n'),
    );
    expect(renderSeed([])).toBe(HEADER.join('\n') + '\n');
  });

  it('writes the news rows after the catalogue, under their own comment line', () => {
    const entries = [cat('settings', { name: 'catalog_revision', value: '1' }), news('settings', { name: 'news_revision', value: '1' }), tr(2, 'bg'), cat('settings', { name: 'translator', value: '' })];
    const text = renderSeed(entries);
    expect(text).toBe(
      [
        ...HEADER,
        "INSERT INTO settings (name, value) VALUES ('catalog_revision', '1');",
        "INSERT INTO settings (name, value) VALUES ('translator', '');",
        '-- News (the rows of migrations 005 to 012).',
        "INSERT INTO settings (name, value) VALUES ('news_revision', '1');",
        insertValues('news_translations', tr(2, 'bg').row) + ';',
        '',
      ].join('\n'),
    );
    expect(textStatements(text).statements).toHaveLength(5);
  });

  it('refuses a value the controller would change', () => {
    expect(() => renderSeed([cat('settings', { name: 'note', value: 'It runs as DEFINER=admin@localhost.' })])).toThrow('database/seed.sql: the controller would change it: Took DEFINER=… off 1 statement(s)');
  });

  it('refuses a statement over 256 KiB, and an entry of no group', () => {
    const huge = news('news_translations', { post_id: 3, locale: 'uk', body_md: 'я'.repeat(131072) });
    expect(() => renderSeed([huge])).toThrow(/^news_translations \(post_id 3, locale uk\): one statement of [\d,]+ bytes, more than the 262,144 \(256 KiB\) a statement may hold$/);
    const odd = { table: 'settings', row: { name: 'x', value: '1' }, group: 'other' } as unknown as SeedEntry;
    expect(() => renderSeed([odd])).toThrow('settings (name x) has the group "other": catalogue or news');
  });
});

describe('measure', () => {
  it('counts the statements as the controller splits them, in UTF-8 bytes', () => {
    const text = "-- a comment; not a statement\nINSERT INTO t (a) VALUES ('x;\ny');\nINSERT INTO t (a) VALUES ('я');\n";
    expect(measure(text)).toEqual({ statements: 2, bytes: 64, largest: 33, fits: true });
    expect(measure('SELECT 1;\n'.repeat(378)).fits).toBe(true);
    expect(measure('SELECT 1;\n'.repeat(379)).fits).toBe(false);
    expect(measure('')).toEqual({ statements: 0, bytes: 0, largest: 0, fits: true });
  });
});

// The plain INSERTs of seed.sql read back into the rows that render them.
function parseInsert(s: string): { table: string; row: Row } {
  const m = /^INSERT INTO (\w+) \(([^)]*)\) VALUES \(/.exec(s);
  if (!m) throw new Error('not a plain INSERT: ' + s.slice(0, 80));
  const cols = m[2].split(', ');
  const values: SeedValue[] = [];
  let i = m[0].length;
  for (;;) {
    if (s[i] === "'") {
      let value = '';
      let j = i + 1;
      for (;;) {
        const k = s.indexOf("'", j);
        if (k < 0) throw new Error('an unterminated literal: ' + s.slice(i, i + 80));
        value += s.slice(j, k);
        if (s[k + 1] !== "'") {
          i = k + 1;
          break;
        }
        value += "'";
        j = k + 2;
      }
      values.push(value);
    } else if (s.startsWith('NULL', i)) {
      values.push(null);
      i += 4;
    } else if (s.startsWith("_utf8mb4 X'", i)) {
      const k = s.indexOf("'", i + 11);
      values.push(Buffer.from(s.slice(i + 11, k), 'hex').toString('utf8'));
      i = k + 1;
    } else {
      const n = /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/.exec(s.slice(i, i + 40));
      if (!n) throw new Error('an unexpected value: ' + s.slice(i, i + 40));
      values.push(Number(n[0]));
      i += n[0].length;
    }
    if (s.startsWith(', ', i)) i += 2;
    else if (i === s.length - 1 && s[i] === ')') break;
    else throw new Error('unexpected text: ' + s.slice(i, i + 40));
  }
  if (values.length !== cols.length) throw new Error(`${cols.length} columns, ${values.length} values: ${s.slice(0, 80)}`);
  return { table: m[1], row: Object.fromEntries(cols.map((c, k) => [c, values[k]])) };
}

describe("this project's database/seed.sql", () => {
  const text = readFileSync(join(ROOT, 'database/seed.sql'), 'utf8');
  const statements = textStatements(text).statements;
  const entries: SeedEntry[] = statements.slice(1).map((s) => {
    const { table, row } = parseInsert(s);
    const isNews = table.startsWith('news_') || (table === 'settings' && row.name === 'news_revision');
    return isNews ? news(table, row) : cat(table, row);
  });

  it('is SET NAMES, then one INSERT per row that insertValues writes byte for byte', () => {
    expect(statements[0]).toBe('SET NAMES utf8mb4');
    expect(entries.map((e) => insertValues(e.table, e.row))).toEqual(statements.slice(1));
  });

  it('comes back from renderSeed unchanged, apart from the header line of v1.0.0', () => {
    const lines = renderSeed(entries).split('\n');
    const now = text.split('\n');
    expect(lines.slice(1)).toEqual(now.slice(1));
    expect([lines[0], '-- Generated by scripts/gen-seed.mjs from content/catalog/. Do not edit by hand: change the JSON and run npm run seed.']).toContain(now[0]);
  });

  it('renders as three catalogue migrations of one batch each, once pictures and documents have their ids', () => {
    // gen-seed gives product_images and product_documents explicit ids in emission order (AUTO_INCREMENT's values).
    const next: Record<string, number> = { product_images: 1, product_documents: 1 };
    const catalogue = entries
      .filter((e) => e.group === 'catalogue')
      .map((e) => (e.table in next && !('id' in e.row) ? cat(e.table, { id: next[e.table]++, ...e.row }) : e));
    const files = renderGroup('catalogue', catalogue, SCHEMA);
    const counts = [...files.values()].map((t) => measure(t));
    for (const m of counts) expect(m).toMatchObject({ fits: true });
    for (const m of counts) expect(m.largest).toBeLessThanOrEqual(STATEMENT_MAX_BYTES);
    const in001 = planFile('001_catalogue.sql').tables;
    const translations = (langs: readonly string[] | undefined) => catalogue.filter((e) => e.table === 'product_translations' && langs?.includes(String(e.row.locale))).length;
    expect(counts.map((m) => m.statements)).toEqual([
      catalogue.filter((e) => in001.includes(e.table)).length,
      translations(planFile('002_catalogue_translations_fr_de_uk.sql').locales),
      translations(planFile('003_catalogue_translations_it_es_bg.sql').locales) + 1,
    ]);
    expect(counts.reduce((n, m) => n + m.statements, 0)).toBe(catalogue.length + 1);
  });
});

describe('readLock and appendLock', () => {
  const sha = (c: string) => c.repeat(40);
  const project = (name: string, lock?: string) => {
    const root = join(TMP, name);
    mkdirSync(join(root, 'database'), { recursive: true });
    if (lock !== undefined) writeFileSync(join(root, LOCK_FILE), lock);
    return root;
  };
  const lockText = (root: string) => readFileSync(join(root, LOCK_FILE), 'utf8');

  it('reads nothing when there is no lock yet', () => {
    expect(LOCK_FILE).toBe('database/migrations.lock');
    expect(readLock(project('none'))).toEqual(new Map());
    expect(readLock(project('empty', ''))).toEqual(new Map());
  });

  it('appends one "<sha1>  <name>" line per file and reads them back in file order', () => {
    const root = project('append');
    appendLock(root, [
      { name: '001_catalogue.sql', sha1: sha('a') },
      { name: '002_b.sql', sha1: sha('b') },
    ]);
    appendLock(root, [{ name: '010_c.sql', sha1: sha('c') }]);
    appendLock(root, []);
    expect(lockText(root)).toBe(`${sha('a')}  001_catalogue.sql\n${sha('b')}  002_b.sql\n${sha('c')}  010_c.sql\n`);
    expect([...readLock(root)]).toEqual([
      ['001_catalogue.sql', sha('a')],
      ['002_b.sql', sha('b')],
      ['010_c.sql', sha('c')],
    ]);
  });

  it('pins the sha1 of the bytes written, as sha1sum -c checks them', () => {
    const root = project('real');
    const text = "INSERT INTO settings (name, value) SELECT 'a', '1' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM settings WHERE name = 'a');\n";
    mkdirSync(join(root, 'database/migrations'));
    writeFileSync(join(root, 'database/migrations/001_a.sql'), text);
    const sha1 = createHash('sha1').update(readFileSync(join(root, 'database/migrations/001_a.sql'))).digest('hex');
    appendLock(root, [{ name: '001_a.sql', sha1 }]);
    expect(lockText(root)).toBe(`${sha1}  001_a.sql\n`);
  });

  it('ends a last line that has no newline before appending', () => {
    const root = project('no-newline', `${sha('a')}  001_a.sql`);
    expect([...readLock(root)]).toEqual([['001_a.sql', sha('a')]]);
    appendLock(root, [{ name: '002_b.sql', sha1: sha('b') }]);
    expect(lockText(root)).toBe(`${sha('a')}  001_a.sql\n${sha('b')}  002_b.sql\n`);
  });

  it('refuses a malformed or repeated line, naming it', () => {
    const malformed = 'database/migrations.lock line';
    expect(() => readLock(project('one-space', `${sha('a')} 001_a.sql\n`))).toThrow(`${malformed} 1 isn't "<sha1>  <name>"`);
    expect(() => readLock(project('crlf', `${sha('a')}  001_a.sql\r\n`))).toThrow(`${malformed} 1`);
    expect(() => readLock(project('upper', `${sha('A')}  001_a.sql\n`))).toThrow(`${malformed} 1`);
    expect(() => readLock(project('name', `${sha('a')}  001_a.sql\n${sha('b')}  2_b.sql\n`))).toThrow(`${malformed} 2`);
    expect(() => readLock(project('blank', `${sha('a')}  001_a.sql\n\n`))).toThrow(`${malformed} 2`);
    expect(() => readLock(project('twice', `${sha('a')}  001_a.sql\n${sha('b')}  001_a.sql\n`))).toThrow('database/migrations.lock lists 001_a.sql twice');
  });

  it('refuses to list a file twice, out of order or with a bad line, and then writes nothing', () => {
    const lock = `${sha('a')}  001_a.sql\n${sha('b')}  002_b.sql\n`;
    const root = project('refuse', lock);
    expect(() => appendLock(root, [{ name: '002_b.sql', sha1: sha('c') }])).toThrow("database/migrations.lock can't list 002_b.sql twice");
    expect(() =>
      appendLock(root, [
        { name: '003_c.sql', sha1: sha('c') },
        { name: '003_c.sql', sha1: sha('d') },
      ]),
    ).toThrow("can't list 003_c.sql twice");
    expect(() => appendLock(root, [{ name: '000_z.sql', sha1: sha('c') }])).toThrow("database/migrations.lock would list 000_z.sql after 002_b.sql: it keeps the controller's order");
    expect(() => appendLock(root, [{ name: '003_c.sql', sha1: 'abc' }])).toThrow('appendLock: not a lock line');
    expect(() => appendLock(root, [{ name: '003_C.sql', sha1: sha('c') }])).toThrow('appendLock: not a lock line');
    expect(lockText(root)).toBe(lock);
    expect(() => appendLock(project('broken', 'not a lock\n'), [{ name: '001_a.sql', sha1: sha('a') }])).toThrow(`database/migrations.lock line 1`);
  });
});
