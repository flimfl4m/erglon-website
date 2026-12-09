import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  CREATE_MIGRATIONS_TABLE,
  MIGRATIONS_TABLE,
  ONE_BATCH,
  PORTED_FROM,
  describeState,
  fileStatements,
  fitsOneBatch,
  ident,
  isDataOnly,
  isSessionSetting,
  migrationState,
  phpBatches,
  prepareStatements,
  projectDatabase,
  recordMigration,
  runList,
  schemaColumns,
  schemaTables,
  setupStatements,
  splitSql,
  sqlString,
  textStatements,
  type ProjectDatabase,
} from '../../scripts/lib/sitedb.mjs';
import cases from '../fixtures/sql-cases.json';

// The port of the controller's database rules. The fixture's expected values were made by the controller's own sql.ts;
// npm run check:migrations runs both splitters on the same inputs, so a change on either side shows.

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TMP = mkdtempSync(join(tmpdir(), 'erglon-sitedb-'));
afterAll(() => rmSync(TMP, { recursive: true, force: true }));

const sha1 = (text: string) => createHash('sha1').update(text).digest('hex');

/** A made-up project folder: relative path → file text. */
function makeProject(name: string, files: Record<string, string>): string {
  const root = join(TMP, name);
  mkdirSync(root, { recursive: true });
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(join(root, rel, '..'), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}

function mustProject(root: string): ProjectDatabase {
  const p = projectDatabase(root);
  if (!p) throw new Error('no database/ in ' + root);
  return p;
}

const NOTE_DB = (n: number) => `Left out ${n} CREATE DATABASE / USE line(s): it imports into the live database you set, whatever the file was exported from.`;
const NOTE_LOCKS = (n: number) => `Left out ${n} LOCK / UNLOCK TABLES line(s) (only a speed-up, and shared hosts often refuse them).`;
const NOTE_DEFINER = (n: number) => `Took DEFINER=… off ${n} statement(s) (it names a user from where the file came from; the live login is used instead).`;

describe('splitSql, prepareStatements and isSessionSetting (tests/fixtures/sql-cases.json)', () => {
  for (const c of cases as { name: string; sql: string; statements: string[]; prepared: string[]; notes: string[]; session: boolean[] }[]) {
    it(c.name, () => {
      expect(splitSql(c.sql)).toEqual(c.statements);
      expect(prepareStatements(c.statements)).toEqual({ statements: c.prepared, notes: c.notes });
      expect(textStatements(c.sql)).toEqual({ statements: c.prepared, notes: c.notes });
      expect(c.prepared.map(isSessionSetting)).toEqual(c.session);
    });
  }
});

describe('prepareStatements', () => {
  it('leaves out CREATE DATABASE, USE, LOCK TABLES and UNLOCK TABLES, and takes DEFINER off, with the controller notes', () => {
    const r = prepareStatements([
      'CREATE DATABASE shop',
      'USE shop',
      'LOCK TABLES t WRITE',
      'INSERT INTO t VALUES (1)',
      'UNLOCK TABLES',
      'CREATE DEFINER=`u`@`h` VIEW v AS SELECT 1',
    ]);
    expect(r.statements).toEqual(['INSERT INTO t VALUES (1)', 'CREATE VIEW v AS SELECT 1']);
    expect(r.notes).toEqual([NOTE_DB(2), NOTE_LOCKS(2), NOTE_DEFINER(1)]);
  });

  it('changes nothing and says nothing about ordinary statements', () => {
    expect(prepareStatements(['SET NAMES utf8mb4', 'CREATE TABLE t (id INT)', "INSERT INTO t VALUES ('USE x')"])).toEqual({
      statements: ['SET NAMES utf8mb4', 'CREATE TABLE t (id INT)', "INSERT INTO t VALUES ('USE x')"],
      notes: [],
    });
  });
});

describe('isSessionSetting, sqlString and ident', () => {
  it('finds SET statements, also inside /*! */ and after /* */ comments', () => {
    expect(isSessionSetting('SET NAMES utf8mb4')).toBe(true);
    expect(isSessionSetting('/*!40101 SET NAMES utf8 */')).toBe(true);
    expect(isSessionSetting('/* note */ set sql_mode = ""')).toBe(true);
    expect(isSessionSetting('SETTINGS')).toBe(false);
    expect(isSessionSetting('UPDATE settings SET value = 1')).toBe(false);
    // sql.ts's lead skips only /* */ comments (the splitter has already dropped the others).
    expect(isSessionSetting('-- note\nSET x = 1')).toBe(false);
  });

  it('writes strings with the escapes of mysql_real_escape_string', () => {
    expect(sqlString("it's")).toBe("'it\\'s'");
    expect(sqlString('a\\b')).toBe("'a\\\\b'");
    expect(sqlString('\0\n\r\b\t\x1a"')).toBe("'\\0\\n\\r\\b\\t\\Z\\\"'");
    expect(sqlString('Доставка 🚀')).toBe("'Доставка 🚀'");
  });

  it('quotes names with backticks', () => {
    expect(ident('a`b')).toBe('`a``b`');
    expect(ident(MIGRATIONS_TABLE)).toBe('`_rebuildly_migrations`');
  });
});

describe('the migrations table', () => {
  it('is created and written with the controller texts, byte for byte', () => {
    expect(MIGRATIONS_TABLE).toBe('_rebuildly_migrations');
    expect(CREATE_MIGRATIONS_TABLE).toBe(
      'CREATE TABLE IF NOT EXISTS `_rebuildly_migrations` (`name` VARCHAR(191) NOT NULL PRIMARY KEY, `sha1` CHAR(40) NOT NULL, `applied_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    );
    const sha = 'ab'.repeat(20);
    expect(recordMigration({ name: '001_catalogue.sql', sha1: sha })).toBe(`INSERT INTO \`_rebuildly_migrations\` (\`name\`, \`sha1\`) VALUES ('001_catalogue.sql', '${sha}')`);
    expect(recordMigration({ name: "it's.sql", sha1: sha })).toBe(`INSERT INTO \`_rebuildly_migrations\` (\`name\`, \`sha1\`) VALUES ('it\\'s.sql', '${sha}')`);
  });
});

describe('isDataOnly', () => {
  it('is true for INSERT, REPLACE, UPDATE and DELETE, also after leading --, # and /* */ comments', () => {
    expect(isDataOnly(['INSERT INTO t VALUES (1)', 'replace into t values (2)', 'UPDATE t SET a = 1 WHERE id = 1', 'DELETE FROM t WHERE id = 1'])).toBe(true);
    expect(isDataOnly(['-- note\nINSERT INTO t VALUES (1)', '# note\nUPDATE t SET a = 1', '/* note */ DELETE FROM t', '--x\n# y\n/* z */\n REPLACE INTO t VALUES (1)'])).toBe(true);
  });

  it('is false for no statements, for any CREATE and for anything else', () => {
    expect(isDataOnly([])).toBe(false);
    expect(isDataOnly(['INSERT INTO t VALUES (1)', 'CREATE TABLE u (id INT)'])).toBe(false);
    expect(isDataOnly(['CREATE TABLE IF NOT EXISTS u (id INT)'])).toBe(false);
    expect(isDataOnly(['SET NAMES utf8mb4', 'INSERT INTO t VALUES (1)'])).toBe(false);
    expect(isDataOnly(['/*!40000 x */ INSERT INTO t VALUES (1)'])).toBe(false);
    expect(isDataOnly(['INSERTED'])).toBe(false);
    expect(isDataOnly(['-- a comment that never ends INSERT INTO t'])).toBe(false);
  });
});

describe('fitsOneBatch', () => {
  it('allows 378 statements (380 with START TRANSACTION and COMMIT), not 379', () => {
    expect(ONE_BATCH).toEqual({ statements: 380, bytes: 409600 });
    expect(fitsOneBatch(Array.from({ length: 378 }, () => 'x'))).toBe(true);
    expect(fitsOneBatch(Array.from({ length: 379 }, () => 'x'))).toBe(false);
  });

  it('allows 409,599 bytes, not 409,600', () => {
    expect(fitsOneBatch(['x'.repeat(409598), 'y'])).toBe(true);
    expect(fitsOneBatch(['x'.repeat(409599), 'y'])).toBe(false);
  });

  it('counts UTF-8 bytes: a Cyrillic letter is 2', () => {
    expect(fitsOneBatch(['я'.repeat(204799) + 'x'])).toBe(true);
    expect(fitsOneBatch(['я'.repeat(204800)])).toBe(false);
  });
});

describe('runList', () => {
  const m = { name: '005_news_posts.sql', sha1: 'c'.repeat(40) };

  it('wraps a data file that fits one batch in a transaction, with its record before COMMIT', () => {
    const s = ['INSERT INTO t VALUES (1)', 'UPDATE t SET a = 2 WHERE id = 1'];
    expect(runList(s, m)).toEqual({ tx: true, run: ['START TRANSACTION', ...s, recordMigration(m), 'COMMIT'] });
  });

  it('runs schema changes as they are, then the record', () => {
    const s = ['CREATE TABLE IF NOT EXISTS t (id INT)', 'INSERT INTO t VALUES (1)'];
    expect(runList(s, m)).toEqual({ tx: false, run: [...s, recordMigration(m)] });
    expect(runList(s, m, { direct: true })).toEqual({ tx: false, run: [...s, recordMigration(m)] });
  });

  it('uses a transaction for a data file over one batch only when connected directly', () => {
    const s = Array.from({ length: 379 }, (_, k) => `INSERT INTO t VALUES (${k})`);
    expect(runList(s, m)).toEqual({ tx: false, run: [...s, recordMigration(m)] });
    expect(runList(s, m, { direct: true })).toEqual({ tx: true, run: ['START TRANSACTION', ...s, recordMigration(m), 'COMMIT'] });
  });
});

describe('projectDatabase', () => {
  it('lists *.sql migrations in numeric name order, whatever the case of .sql, with the sha1 of their bytes', () => {
    const files = {
      'database/schema.sql': 'CREATE TABLE t (id INT);\n',
      'database/migrations/.gitkeep': '',
      'database/migrations/10_b.sql': 'INSERT INTO t VALUES (10);\n',
      'database/migrations/2_a.sql': 'INSERT INTO t VALUES (2);\r\n',
      'database/migrations/3_c.SQL': '﻿INSERT INTO t VALUES (3);\n',
      'database/migrations/notes.txt': 'not SQL',
    };
    const root = makeProject('order', files);
    mkdirSync(join(root, 'database/migrations/folder.sql'));
    const mig = (name: keyof typeof files) => ({ name: name.slice('database/migrations/'.length), file: join(root, name), sha1: sha1(files[name]) });
    expect(projectDatabase(root)).toEqual({
      dir: join(root, 'database'),
      schema: join(root, 'database/schema.sql'),
      seed: null,
      migrations: [mig('database/migrations/2_a.sql'), mig('database/migrations/3_c.SQL'), mig('database/migrations/10_b.sql')],
    });
  });

  it('is null without a database folder, or with nothing in it', () => {
    expect(projectDatabase(makeProject('none', { 'README.md': 'x' }))).toBeNull();
    expect(projectDatabase(makeProject('empty', { 'database/migrations/.gitkeep': '' }))).toBeNull();
  });

  it('reads this project: schema.sql, seed.sql and the migrations in order', () => {
    const p = mustProject(ROOT);
    expect(p.schema).toBe(join(ROOT, 'database/schema.sql'));
    expect(p.seed).toBe(join(ROOT, 'database/seed.sql'));
    const names = p.migrations.map((m) => m.name);
    expect(names).toEqual([...names].sort());
  });
});

describe('fileStatements and setupStatements', () => {
  it('reads a file as UTF-8 and readies its statements', () => {
    const root = makeProject('file', { 'one.sql': "USE x;\nINSERT INTO t VALUES ('é; 🚀');\n" });
    expect(fileStatements(join(root, 'one.sql'))).toEqual({ statements: ["INSERT INTO t VALUES ('é; 🚀')"], notes: [NOTE_DB(1)] });
  });

  it('sets up with schema.sql, then seed.sql, then the migrations table and one record per migration', () => {
    const root = makeProject('setup', {
      'database/schema.sql': 'SET NAMES utf8mb4;\nCREATE TABLE t (id INT);\nCREATE TABLE v (id INT);\n',
      'database/seed.sql': '-- seed\nINSERT INTO t VALUES (1);\nINSERT INTO t VALUES (2);\nINSERT INTO v VALUES (3);\n',
      'database/migrations/001_a.sql': 'CREATE TABLE IF NOT EXISTS v (id INT);\n',
      'database/migrations/002_b.sql': 'INSERT INTO v VALUES (3);\n',
    });
    const p = mustProject(root);
    const s = setupStatements(p);
    expect(s.statements).toEqual([
      'SET NAMES utf8mb4',
      'CREATE TABLE t (id INT)',
      'CREATE TABLE v (id INT)',
      'INSERT INTO t VALUES (1)',
      'INSERT INTO t VALUES (2)',
      'INSERT INTO v VALUES (3)',
      CREATE_MIGRATIONS_TABLE,
      recordMigration(p.migrations[0]),
      recordMigration(p.migrations[1]),
    ]);
    expect(s.parts).toEqual(['schema.sql (3)', 'seed.sql (3)', '2 migration(s) recorded as already applied']);
    expect(s.notes).toEqual([]);
  });

  it('still creates the migrations table when there is no seed and no migration', () => {
    const p = mustProject(makeProject('schema-only', { 'database/schema.sql': 'USE x;\nCREATE TABLE t (id INT);\n' }));
    expect(setupStatements(p)).toEqual({ statements: ['CREATE TABLE t (id INT)', CREATE_MIGRATIONS_TABLE], notes: [NOTE_DB(1)], parts: ['schema.sql (1)'] });
  });
});

describe('migrationState and describeState', () => {
  const mf = (name: string, c: string) => ({ name, file: `/p/database/migrations/${name}`, sha1: c.repeat(40) });
  const project: ProjectDatabase = { dir: '/p/database', schema: '/p/database/schema.sql', seed: null, migrations: [mf('001_a.sql', 'a'), mf('002_b.sql', 'b'), mf('003_c.sql', 'c')] };
  const rec = (name: string, c: string, at: string | null = '2026-12-03 10:00:00') => ({ name, sha1: c.repeat(40), applied_at: at });

  it('splits the migrations into pending, changed and missing, with the records in name order', () => {
    const st = migrationState(['categories', MIGRATIONS_TABLE, 'settings'], [rec('004_gone.sql', 'd'), rec('002_b.sql', 'f', null), rec('001_a.sql', 'a')], project);
    expect(st).toEqual({
      tables: ['categories', 'settings'],
      tracked: true,
      applied: [rec('001_a.sql', 'a'), rec('002_b.sql', 'f', null), rec('004_gone.sql', 'd')],
      pending: [project.migrations[2]],
      changed: [project.migrations[1]],
      missing: ['004_gone.sql'],
    });
    expect(describeState(st, 'staging')).toEqual([
      '1 migration pending on staging: 003_c.sql',
      "⚠ 002_b.sql changed after it was applied on staging: it won't be run again. Put the change in a new migration.",
      '⚠ Applied on staging but no longer in the project: 004_gone.sql',
    ]);
  });

  it('ignores records when the database has no migrations table', () => {
    const st = migrationState(['settings'], [rec('001_a.sql', 'a')], project);
    expect(st).toMatchObject({ tables: ['settings'], tracked: false, applied: [], pending: project.migrations, changed: [], missing: [] });
    expect(describeState(st, 'live')).toEqual(['3 migrations pending on live: 001_a.sql, 002_b.sql, 003_c.sql']);
  });

  it('says when a database is empty, and when it is up to date', () => {
    expect(describeState(migrationState([], [], project), 'staging')).toEqual(['The staging database is empty: Set up database creates it from database/schema.sql.']);
    const all = [rec('001_a.sql', 'a'), rec('002_b.sql', 'b'), rec('003_c.sql', 'c')];
    // Only the migrations table: tracked, so not empty.
    expect(describeState(migrationState([MIGRATIONS_TABLE], all, project), 'local')).toEqual(['The local database is up to date with database/migrations (3 applied).']);
  });
});

describe('phpBatches', () => {
  it('cuts at 400 statements', () => {
    const s = Array.from({ length: 801 }, (_, k) => `INSERT INTO t VALUES (${k})`);
    expect(phpBatches(s).map((b) => b.length)).toEqual([400, 400, 1]);
    expect(phpBatches(s).flat()).toEqual(s);
    expect(phpBatches([])).toEqual([]);
  });

  it('cuts at 524,288 characters', () => {
    const half = 'x'.repeat(262144);
    expect(phpBatches([half, half, 'y']).map((b) => b.length)).toEqual([2, 1]);
    expect(phpBatches([half, half + 'x', 'y']).map((b) => b.length)).toEqual([1, 2]);
    // A longer statement goes alone.
    expect(phpBatches(['x'.repeat(600000), 'y']).map((b) => b.length)).toEqual([1, 1]);
  });

  it('counts String length, not bytes', () => {
    // 800,000 bytes in UTF-8, but 400,000 characters: one request.
    expect(phpBatches(['я'.repeat(200000), 'я'.repeat(200000)]).map((b) => b.length)).toEqual([2]);
  });
});

describe('schemaTables and schemaColumns', () => {
  it('reads the column names of each CREATE TABLE, in order', () => {
    const text = [
      'SET NAMES utf8mb4;',
      '-- a comment line',
      'CREATE TABLE a (',
      '  id INT UNSIGNED NOT NULL AUTO_INCREMENT,',
      "  kind ENUM('x,y', 'z') NOT NULL DEFAULT 'x,y',",
      '  price DECIMAL(10,2) NULL, /* a comment, with a comma */',
      '  `select` VARCHAR(10) NULL,',
      '  key_name VARCHAR(20) NULL,',
      '  PRIMARY KEY (id),',
      '  UNIQUE KEY uq_a (kind, price),',
      '  KEY ix_a (key_name),',
      '  INDEX ix_b (price),',
      '  CONSTRAINT fk_a FOREIGN KEY (id) REFERENCES b (id) ON DELETE CASCADE,',
      '  FULLTEXT KEY ft_a (kind),',
      '  CHECK (price > 0)',
      ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;',
      'CREATE TABLE IF NOT EXISTS `b c` (`x``y` INT, z TEXT);',
      'INSERT INTO a (id) VALUES (1);',
      'CREATE TABLE d LIKE a;',
      'CREATE TEMPORARY TABLE tmp (q INT);',
    ].join('\n');
    expect(schemaTables(text)).toEqual(['a', 'b c', 'd']);
    expect([...schemaColumns(text)]).toEqual([
      ['a', ['id', 'kind', 'price', 'select', 'key_name']],
      ['b c', ['x`y', 'z']],
      ['d', []],
    ]);
    expect([...schemaColumns(CREATE_MIGRATIONS_TABLE)]).toEqual([[MIGRATIONS_TABLE, ['name', 'sha1', 'applied_at']]]);
  });

  it("reads this project's schema.sql", () => {
    const text = readFileSync(join(ROOT, 'database/schema.sql'), 'utf8');
    const tables = schemaTables(text);
    // The tables of v1.0.0 come first; later ones are appended after audit_log.
    expect(tables.slice(0, 16)).toEqual([
      'categories',
      'category_translations',
      'products',
      'product_translations',
      'product_images',
      'product_documents',
      'product_related',
      'slug_redirects',
      'enquiries',
      'newsletter_subscribers',
      'admin_users',
      'admin_sessions',
      'password_resets',
      'settings',
      'rate_limits',
      'audit_log',
    ]);
    const columns = schemaColumns(text);
    expect(columns.get('settings')).toEqual(['name', 'value', 'updated_at']);
    expect(columns.get('product_related')).toEqual(['product_id', 'related_id', 'sort_order']);
    for (const t of tables) expect(columns.get(t)?.length, t).toBeGreaterThan(0);
  });
});

describe('PORTED_FROM', () => {
  it('pins the four controller files the port follows', () => {
    expect(Object.keys(PORTED_FROM)).toEqual(['sql.ts', 'migrations.ts', 'client.ts', 'helper.ts']);
    for (const v of Object.values(PORTED_FROM)) expect(v).toMatch(/^[0-9a-f]{40}$/);
  });
});
