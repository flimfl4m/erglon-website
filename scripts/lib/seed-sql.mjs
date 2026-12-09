// SQL for database/seed.sql and the generated migrations (database/migrations/001-012), rendered from the row
// builders' entries: { table, row, group }, columns in the row's key order. seed.sql gets plain INSERTs; Set up runs
// it once, on an empty database. The migrations get guarded INSERTs, which skip a row that is already there and stop
// on a clash with a different row. They have to: when a statement fails, the controller has already committed the
// ones before it, and the next Apply runs the file again from statement 1.
// Every file is read back with the controller's own splitter (sitedb.mjs) before it is returned, so Set up and Apply
// run exactly the statements written here.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ONE_BATCH, fitsOneBatch, schemaColumns, textStatements } from './sitedb.mjs';

export const SEED_TIME = '2026-12-02 00:00:00';

/** The most one statement may hold, in UTF-8 bytes: far under a shared host's 1 MB max_allowed_packet. */
export const STATEMENT_MAX_BYTES = 262144;

const freezeAll = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freezeAll(v);
  return Object.freeze(o);
};

/**
 * The columns that make a seed row the same row, for the NOT EXISTS guard: the primary key and the unique keys, plus
 * the natural key where the only key is a surrogate id. A different row at a seed id (one made in the staging admin)
 * then fails loudly with a duplicate key instead of being skipped.
 */
export const IDENTITY = freezeAll({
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

/**
 * The generated migrations, in the controller's order. A data file takes, in stream order, the entries of its group
 * whose table is in `tables` and, when `locales` is given, whose row.locale is in it. `bump` adds the revision update
 * as the last statement. The ddl file copies the tables' CREATE TABLE from schema.sql, with IF NOT EXISTS.
 * The names are fixed: once a group is written, its files are frozen in database/migrations.lock.
 */
export const MIGRATION_PLAN = freezeAll([
  {
    name: '001_catalogue.sql',
    group: 'catalogue',
    kind: 'data',
    about: 'the catalogue: settings, categories, products, pictures, documents, related products',
    tables: ['settings', 'categories', 'category_translations', 'products', 'product_images', 'product_documents', 'product_related'],
  },
  { name: '002_catalogue_translations_fr_de_uk.sql', group: 'catalogue', kind: 'data', about: 'catalogue translations fr, de, uk', tables: ['product_translations'], locales: ['fr', 'de', 'uk'] },
  {
    name: '003_catalogue_translations_it_es_bg.sql',
    group: 'catalogue',
    kind: 'data',
    about: 'catalogue translations it, es, bg, then catalog_revision + 1',
    tables: ['product_translations'],
    locales: ['it', 'es', 'bg'],
    bump: 'catalog_revision',
  },
  {
    name: '004_news_tables.sql',
    group: 'news',
    kind: 'ddl',
    about: 'the news tables exactly as in database/schema.sql, with IF NOT EXISTS so it can run again',
    tables: ['news_posts', 'news_translations', 'news_images', 'news_attachments', 'news_slug_redirects'],
  },
  {
    name: '005_news_posts.sql',
    group: 'news',
    kind: 'data',
    about: 'news posts, pictures, attachments and the news_revision setting',
    tables: ['settings', 'news_posts', 'news_images', 'news_attachments', 'news_slug_redirects'],
  },
  { name: '006_news_translations_en.sql', group: 'news', kind: 'data', about: 'news translations en', tables: ['news_translations'], locales: ['en'] },
  { name: '007_news_translations_fr.sql', group: 'news', kind: 'data', about: 'news translations fr', tables: ['news_translations'], locales: ['fr'] },
  { name: '008_news_translations_de.sql', group: 'news', kind: 'data', about: 'news translations de', tables: ['news_translations'], locales: ['de'] },
  { name: '009_news_translations_uk.sql', group: 'news', kind: 'data', about: 'news translations uk', tables: ['news_translations'], locales: ['uk'] },
  { name: '010_news_translations_it.sql', group: 'news', kind: 'data', about: 'news translations it', tables: ['news_translations'], locales: ['it'] },
  { name: '011_news_translations_es.sql', group: 'news', kind: 'data', about: 'news translations es', tables: ['news_translations'], locales: ['es'] },
  {
    name: '012_news_translations_bg.sql',
    group: 'news',
    kind: 'data',
    about: 'news translations bg, then news_revision + 1',
    tables: ['news_translations'],
    locales: ['bg'],
    bump: 'news_revision',
  },
]);

const GROUPS = ['catalogue', 'news'];
const CONTENT_DIR = { catalogue: 'content/catalog/', news: 'content/news/' };

/** 409600 -> "409,600". */
const grouped = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const bytesOf = (statements) => statements.reduce((n, s) => n + Buffer.byteLength(s), 0);

// ---------- statements ----------

/**
 * A value as a SQL literal that means the same with or without NO_BACKSLASH_ESCAPES. Quotes are doubled. A string
 * with a backslash becomes a hex literal, so neither the splitter nor the server ever reads a backslash escape.
 * NUL is dropped and a carriage return throws, as the content rules allow neither.
 */
export function sqlLiteral(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  const s = String(v).replace(/\0/g, '');
  if (s.includes('\r')) throw new Error('a carriage return in a seed value: ' + s.slice(0, 60));
  if (s.includes('\\')) return `_utf8mb4 X'${Buffer.from(s, 'utf8').toString('hex').toUpperCase()}'`;
  return "'" + s.replace(/'/g, "''") + "'";
}

/** Table and column names go into the SQL unquoted, as in schema.sql, so they must be plain lowercase names. */
const PLAIN_NAME = /^[a-z][a-z0-9_]*$/;

function columnsOf(table, row) {
  if (!PLAIN_NAME.test(table)) throw new Error(`not a plain table name: ${JSON.stringify(table)}`);
  const cols = Object.keys(row);
  if (!cols.length) throw new Error(`a ${table} row with no columns`);
  for (const c of cols) if (!PLAIN_NAME.test(c)) throw new Error(`${table}: not a plain column name: ${JSON.stringify(c)}`);
  return cols;
}

/** sqlLiteral, with the table and column named when the value is refused. */
function literal(table, col, v) {
  try {
    return sqlLiteral(v);
  } catch (e) {
    throw new Error(`${table}.${col}: ${e.message}`);
  }
}

/** The plain form seed.sql uses: INSERT INTO t (a, b) VALUES (1, 'x'), without the ';'. */
export function insertValues(table, row) {
  const cols = columnsOf(table, row);
  return `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => literal(table, c, row[c])).join(', ')})`;
}

/**
 * The guarded form the migrations use, without the ';':
 * INSERT INTO t (a, b) SELECT 1, 'x' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM t WHERE a = 1 AND …).
 * The same row is skipped; a different row holding its id or a unique value fails with a duplicate key.
 * utf8mb4_unicode_ci compares every character above U+FFFF as equal and a hex literal doesn't compare like a plain
 * one, so an identity value may hold no emoji, no backslash and no carriage return.
 */
export function insertGuarded(table, row, identity = IDENTITY[table]) {
  const cols = columnsOf(table, row);
  if (!identity?.length) throw new Error(`${table} has no identity: add its keys to IDENTITY in scripts/lib/seed-sql.mjs`);
  const guard = identity.map((c) => {
    if (!Object.hasOwn(row, c) || row[c] === undefined) throw new Error(`${table}: the row has no ${c}, which is part of its identity (${identity.join(', ')})`);
    const v = row[c];
    if (v === null) return `${c} IS NULL`;
    if (typeof v === 'number' && !Number.isFinite(v)) throw new Error(`${table}.${c} is part of the row's identity and isn't a finite number: ${v}`);
    if (typeof v === 'string' && /[\\\r\uD800-\uDFFF]/.test(v)) {
      throw new Error(`${table}.${c} is part of the row's identity, so it can't hold a backslash, a carriage return or a character above U+FFFF (an emoji): ${JSON.stringify(v.slice(0, 60))}`);
    }
    return `${c} = ${literal(table, c, v)}`;
  });
  const values = cols.map((c) => literal(table, c, row[c]));
  return `INSERT INTO ${table} (${cols.join(', ')}) SELECT ${values.join(', ')} FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM ${table} WHERE ${guard.join(' AND ')})`;
}

/**
 * The last statement of 003 and 012: the revision + 1, so ETags change and the publisher republishes. The settings
 * value is text, so strict mode would refuse value + 1 on anything but a number: such a value is left alone.
 */
export function bumpRevision(name) {
  if (name !== 'catalog_revision' && name !== 'news_revision') throw new Error(`bumpRevision: ${name} isn't catalog_revision or news_revision`);
  return `UPDATE settings SET value = CAST(CAST(value AS UNSIGNED) + 1 AS CHAR) WHERE name = ${sqlLiteral(name)} AND value REGEXP '^[0-9]{1,18}$'`;
}

// ---------- files ----------

/** "news_translations (post_id 19, locale en)": a row named by its identity, for messages. */
function rowName(table, row) {
  const cols = IDENTITY[table] ?? Object.keys(row).slice(0, 1);
  return `${table} (${cols.map((c) => `${c} ${String(row[c]).slice(0, 60)}`).join(', ')})`;
}

/** The statement, once it is known to be within STATEMENT_MAX_BYTES. `what` names it in the error. */
function capped(sql, what) {
  const bytes = Buffer.byteLength(sql);
  if (bytes > STATEMENT_MAX_BYTES) {
    throw new Error(`${what()}: one statement of ${grouped(bytes)} bytes, more than the ${grouped(STATEMENT_MAX_BYTES)} (256 KiB) a statement may hold`);
  }
  return sql;
}

/**
 * A migration statement that npm run check:migrations will accept: its lint reads the file's lines, quoted values
 * included, and refuses a line starting with DELIMITER and any "/*!". Better refused here, before the file is frozen.
 */
function lintSafe(sql, what) {
  if (/^[ \t]*DELIMITER[ \t]/im.test(sql) || sql.includes('/*!')) {
    throw new Error(`${what()}: a line starting with DELIMITER or a "/*!" in it, which check:migrations refuses in a migration file`);
  }
  return sql;
}

function checkGroups(entries) {
  for (const e of entries) if (!GROUPS.includes(e.group)) throw new Error(`${rowName(e.table, e.row)} has the group ${JSON.stringify(e.group)}: catalogue or news`);
}

/** The controller's splitter has to read back exactly the statements written, and leave every one as it is. */
function readsBack(name, text, statements) {
  const r = textStatements(text);
  if (r.notes.length) throw new Error(`${name}: the controller would change it: ${r.notes.join(' ')}`);
  const n = Math.max(r.statements.length, statements.length);
  for (let i = 0; i < n; i++) {
    if (r.statements[i] !== statements[i]) {
      const s = statements[i] ?? r.statements[i];
      throw new Error(`${name}: the controller's splitter reads ${r.statements.length} statements where ${statements.length} were written, the first difference at statement ${i + 1}: ${s.slice(0, 80)}`);
    }
  }
}

/**
 * The text of database/seed.sql: SET NAMES, then the catalogue entries and, when there are any, the news entries under
 * their own comment line, one plain INSERT each, each group in the order given. Throws on a statement over
 * STATEMENT_MAX_BYTES and on a value the controller would change.
 */
export function renderSeed(entries) {
  checkGroups(entries);
  const statements = ['SET NAMES utf8mb4'];
  const lines = [
    '-- Generated by scripts/gen-seed.mjs from content/catalog/ and content/news/. Do not edit by hand: change the JSON and run npm run seed.',
    '-- Runs once, on an empty database, after schema.sql. One row per INSERT (Deploy splits on ";").',
    'SET NAMES utf8mb4;',
  ];
  for (const group of GROUPS) {
    const mine = entries.filter((e) => e.group === group);
    if (group === 'news' && mine.length) lines.push('-- News (the rows of migrations 005 to 012).');
    for (const e of mine) {
      const s = capped(insertValues(e.table, e.row), () => rowName(e.table, e.row));
      statements.push(s);
      lines.push(s + ';');
    }
  }
  const text = lines.join('\n') + '\n';
  readsBack('database/seed.sql', text, statements);
  return text;
}

/**
 * The message for statements that don't fit one controller batch (378 statements and under 409,600 bytes, as split),
 * or null when they fit. A data file that fits runs inside START TRANSACTION … COMMIT in one request.
 */
export function batchProblem(name, statements) {
  if (fitsOneBatch(statements)) return null;
  return `${name}: ${statements.length} statements, ${grouped(bytesOf(statements))} bytes: more than one controller batch (${ONE_BATCH.statements - 2} statements, ${grouped(ONE_BATCH.bytes)} bytes)`;
}

/** 004: each planned table's CREATE TABLE from schema.sql, in schema order, made IF NOT EXISTS. */
function ddlStatements(f, schemaText) {
  const found = new Map();
  for (const s of textStatements(schemaText).statements) {
    const m = /^CREATE TABLE (\w+)\s*\(/.exec(s);
    if (!m || !f.tables.includes(m[1])) continue;
    if (found.has(m[1])) throw new Error(`${f.name}: database/schema.sql creates ${m[1]} twice`);
    const sql = 'CREATE TABLE IF NOT EXISTS ' + s.slice('CREATE TABLE '.length);
    const what = () => `${f.name}: CREATE TABLE ${m[1]}`;
    found.set(m[1], lintSafe(capped(sql, what), what));
  }
  const missing = f.tables.filter((t) => !found.has(t));
  if (missing.length) throw new Error(`${f.name}: database/schema.sql has no CREATE TABLE ${missing.join(', ')}`);
  return [...found.values()];
}

function dataStatements(f, picked, columns) {
  if (!picked.length) {
    throw new Error(`${f.name} would hold no rows: the ${f.group} entries have none for ${f.tables.join(', ')}${f.locales ? ` in ${f.locales.join(', ')}` : ''}`);
  }
  for (const e of picked) {
    const known = columns.get(e.table);
    if (!known) throw new Error(`${f.name}: database/schema.sql doesn't create ${e.table}`);
    for (const c of Object.keys(e.row)) if (!known.includes(c)) throw new Error(`${f.name}: ${e.table} has no column ${c} in database/schema.sql (${rowName(e.table, e.row)})`);
  }
  const statements = picked.map((e) => {
    const what = () => rowName(e.table, e.row);
    return lintSafe(capped(insertGuarded(e.table, e.row), what), what);
  });
  if (f.bump) statements.push(bumpRevision(f.bump));
  return statements;
}

/**
 * Every migration file of one group, rendered in memory: file name -> text, in plan order. Entries of the other group
 * are left out. Throws, and so lets the caller write nothing, when an entry of the group belongs to no file or to two,
 * names a column schema.sql doesn't have, or holds a value check:migrations would refuse; when a data file would be
 * empty or more than one controller batch; or when a statement is over STATEMENT_MAX_BYTES.
 */
export function renderGroup(group, entries, schemaText) {
  checkGroups(entries);
  const plan = MIGRATION_PLAN.filter((f) => f.group === group);
  if (!plan.length) throw new Error(`renderGroup: no migration group ${JSON.stringify(group)} (catalogue or news)`);
  const picked = plan.map(() => []);
  for (const e of entries) {
    if (e.group !== group) continue;
    const at = [];
    plan.forEach((f, k) => {
      if (f.kind === 'data' && f.tables.includes(e.table) && (!f.locales || f.locales.includes(e.row.locale))) at.push(k);
    });
    if (at.length !== 1) {
      throw new Error(
        at.length
          ? `${rowName(e.table, e.row)} would go into ${at.map((k) => plan[k].name).join(' and ')}: MIGRATION_PLAN must give each row one file`
          : `${rowName(e.table, e.row)} is in no ${group} migration file: MIGRATION_PLAN has no file for it`,
      );
    }
    picked[at[0]].push(e);
  }
  const columns = schemaColumns(schemaText);
  const files = new Map();
  plan.forEach((f, k) => {
    let head;
    let statements;
    if (f.kind === 'ddl') {
      statements = ddlStatements(f, schemaText);
      head = [`-- ${f.name}: ${f.about}. Generated by npm run seed -- --migrations.`];
    } else {
      statements = dataStatements(f, picked[k], columns);
      const problem = batchProblem(f.name, statements);
      if (problem) throw new Error(problem);
      head = [`-- ${f.name}: ${f.about} (${statements.length} statements). Generated by npm run seed -- --migrations from ${CONTENT_DIR[group]}.`];
    }
    head.push('-- Frozen in database/migrations.lock: never edit or regenerate it; put a later change in a new numbered file.');
    if (f.kind === 'data') head.push('-- Runs again safely: each INSERT skips a row that is already there and stops on a clash with a different row.');
    const text = head.map((l) => l + '\n').join('') + statements.map((s) => s + ';\n').join('');
    if (text.includes('\r')) throw new Error(`${f.name}: a carriage return (database/schema.sql must use LF line ends)`);
    readsBack(f.name, text, statements);
    files.set(f.name, text);
  });
  return files;
}

/** A file's statements as the controller splits them: how many, their UTF-8 bytes, the largest, and whether they fit one batch. */
export function measure(text) {
  const { statements } = textStatements(text);
  let largest = 0;
  for (const s of statements) largest = Math.max(largest, Buffer.byteLength(s));
  return { statements: statements.length, bytes: bytesOf(statements), largest, fits: fitsOneBatch(statements) };
}

// ---------- database/migrations.lock ----------

/** One line per frozen migration, `<sha1>  <name>` in the controller's order (cd database/migrations && sha1sum -c ../migrations.lock). */
export const LOCK_FILE = 'database/migrations.lock';

/** The name a migration file must have: a three-digit number, then lowercase words joined by '_'. */
export const MIGRATION_NAME = /^\d{3}_[a-z0-9]+(?:_[a-z0-9]+)*\.sql$/;

const LOCK_LINE = /^([0-9a-f]{40}) {2}(\S+)$/;
const controllerOrder = (a, b) => a.localeCompare(b, 'en', { numeric: true });

/** The lock as name -> sha1, in file order; empty when there is no lock file. Throws on a malformed or repeated line. */
export function readLock(root) {
  const file = join(root, LOCK_FILE);
  const lock = new Map();
  if (!existsSync(file)) return lock;
  const lines = readFileSync(file, 'utf8').split('\n');
  if (lines.at(-1) === '') lines.pop();
  lines.forEach((line, i) => {
    const m = LOCK_LINE.exec(line);
    if (!m || !MIGRATION_NAME.test(m[2])) throw new Error(`${LOCK_FILE} line ${i + 1} isn't "<sha1>  <name>" (40 lowercase hex digits, two spaces, a migration name): ${JSON.stringify(line.slice(0, 80))}`);
    if (lock.has(m[2])) throw new Error(`${LOCK_FILE} lists ${m[2]} twice`);
    lock.set(m[2], m[1]);
  });
  return lock;
}

/** Freezes files: appends their `<sha1>  <name>` lines. Refuses a name already listed and a line out of the controller's order. */
export function appendLock(root, files) {
  if (!files.length) return;
  const lock = readLock(root);
  for (const f of files) {
    if (!/^[0-9a-f]{40}$/.test(f.sha1) || !MIGRATION_NAME.test(f.name)) throw new Error(`appendLock: not a lock line: ${JSON.stringify(`${f.sha1}  ${f.name}`)}`);
    if (lock.has(f.name)) throw new Error(`${LOCK_FILE} can't list ${f.name} twice`);
    lock.set(f.name, f.sha1);
  }
  const names = [...lock.keys()];
  for (let i = 1; i < names.length; i++) {
    if (controllerOrder(names[i - 1], names[i]) >= 0) throw new Error(`${LOCK_FILE} would list ${names[i]} after ${names[i - 1]}: it keeps the controller's order`);
  }
  const file = join(root, LOCK_FILE);
  const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
  appendFileSync(file, (before && !before.endsWith('\n') ? '\n' : '') + files.map((f) => `${f.sha1}  ${f.name}\n`).join(''));
}
