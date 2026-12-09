// npm run check:migrations: database/ checked by the controller's rules before it ships.
//   0. port   scripts/lib/sitedb.mjs is still the controller's code: the files it was ported from are unchanged, and
//             the controller's own sql.ts (imported) reads every SQL file of the project as the port does
//   1. lint   database/migrations: names, bytes, statements, guarded INSERTs, one controller batch per data file,
//             DDL that MySQL 5.7, MySQL 8 and MariaDB all run, and each planned group whole
//   2. lock   database/migrations.lock: every file frozen, none changed or missing since
//   3-9       on throwaway databases, starting from v1.0.0's database/ (tests/fixtures/db-v1.0.0/): Set up and Apply end with the same
//             tables and rows; every file runs again without harm; a file cut short by a failure finishes on the
//             next Apply; a database set up at v1.0.0 (seed included) and one with staging's admin rows come through
//             Apply; a row that clashes with the seed stops Apply with the controller's error, and Apply finishes
//             once the row is gone
// The databases are erglon_chk_<pid>_<scenario> in erglon-db, made as root; the erglon database is never touched.
// --engines all runs the same on MariaDB 10.4, MySQL 5.7 and MySQL 8.4 containers (erglon-chk-<engine>-<pid>: no
// network, no ports, no mounts; SQL goes in through docker exec). A list of differences too long for the terminal is
// written to .migrations-check/ (git-ignored).
//   node --disable-warning=ExperimentalWarning scripts/check-migrations.mjs [options]
//     --engines local  erglon-db, MariaDB 10.6 (the default)
//     --engines all    then MariaDB 10.4, MySQL 5.7 and MySQL 8.4, one after another
//     --release        also fail while a planned migration group isn't written
//     --lock-new       once every check has passed, freeze the .sql files database/migrations.lock doesn't list
//     --quick          port, lint and lock only: no database
//     --keep           leave the scratch databases and containers for inspection (the next run removes them)
// Exit codes: 0 every check passed, 1 a check failed, 2 it can't run (Docker, erglon-db, tag v1.0.0, an image, an option).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, accessSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { ensureDbContainer, removeContainer } from './lib/docker.mjs';
import { ROOT_DB, applyPending, exec, query } from './lib/localdb.mjs';
import { IDENTITY, LOCK_FILE, MIGRATION_NAME, MIGRATION_PLAN, STATEMENT_MAX_BYTES, appendLock, batchProblem, readLock } from './lib/seed-sql.mjs';
import {
  MIGRATIONS_TABLE,
  PORTED_FROM,
  fileStatements,
  ident,
  isDataOnly,
  isSessionSetting,
  prepareStatements,
  projectDatabase,
  schemaTables,
  setupStatements,
  splitSql,
  sqlString,
  textStatements,
} from './lib/sitedb.mjs';

const ROOT = join(import.meta.dirname, '..');
const MIGRATIONS = 'database/migrations';
const SCHEMA = 'database/schema.sql';
const REPORTS = '.migrations-check';
const CASES = 'tests/fixtures/sql-cases.json';
const BASE = 'v1.0.0';
const BASE_DIR = 'tests/fixtures/db-v1.0.0';
// The Rebuildly controller's code, when it is on this computer (the port check is skipped otherwise).
const COLLECTOR = process.env.REBUILDLY_COLLECTOR ?? join(homedir(), 'collector');
const CONTROLLER = join(COLLECTOR, 'packages/server/src/deploy/sitedb');
const CONTROLLER_SHARED = join(COLLECTOR, 'packages/shared/src/deploy.ts');
const GROUPS = ['catalogue', 'news'];

/** What the port copies from the controller's files besides sql.ts: these lines must still be there, word for word. */
const CONTROLLER_LINES = {
  'migrations.ts': [
    'const ONE_BATCH = { statements: 380, bytes: 400 * 1024 };',
    'const DML = /^(INSERT|REPLACE|UPDATE|DELETE)\\b/i;',
    ".sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))",
    "const tx = isDataOnly(statements) && (client.describe.startsWith('directly') || fitsOneBatch(statements));",
  ],
  'client.ts': ['const BATCH_BYTES = 512 * 1024;', 'const BATCH_STATEMENTS = 400;'],
};
const SHARED_LINE = "export const MIGRATIONS_TABLE = '_rebuildly_migrations';";

/** The other engines of --engines all. They keep their own defaults (MySQL 5.7's latin1, MySQL 8.4's 0900 collation). */
const ENGINES = [
  { key: 'mariadb104', label: 'MariaDB 10.4', image: 'mariadb:10.4' },
  { key: 'mysql57', label: 'MySQL 5.7', image: 'mysql:5.7' },
  { key: 'mysql84', label: 'MySQL 8.4', image: 'mysql:8.4' },
];
const ENGINE_PASSWORD = 'erglon-chk-root';
const READY_SECONDS = 180;

/** Staging as it may be today: v1.0.0's tables with an owner, a session, an audit line, an enquiry and the settings the site writes. */
const STAGING_ROWS = [
  "INSERT INTO admin_users (id, email, name, password_hash, role, created_at, updated_at) VALUES (1, 'owner@example.test', 'Owner', '$2y$10$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyzABCDE', 'owner', '2026-12-03 08:20:00', '2026-12-03 08:20:00')",
  "INSERT INTO admin_sessions (id, user_id, token_hash, csrf_token, created_at, last_seen_at, expires_at) VALUES (1, 1, REPEAT('a', 64), REPEAT('b', 64), '2026-12-03 08:21:00', '2026-12-03 08:21:00', '2026-12-04 08:21:00')",
  "INSERT INTO audit_log (id, user_id, action, created_at) VALUES (1, 1, 'login', '2026-12-03 08:21:00')",
  "INSERT INTO enquiries (id, form, name, email, created_at) VALUES (1, 'contact', 'Test', 'test@example.test', '2026-12-03 08:22:00')",
  "INSERT INTO settings (name, value) VALUES ('ip_secret', REPEAT('c', 64)), ('catalog_revision', '3'), ('deepl_key', 'test-key:fx'), ('enquiry_retention_months', '12'), ('enquiry_purged_on', '2026-12-03')",
];
const STAGING_ADMIN = ['admin_users', 'admin_sessions', 'audit_log', 'enquiries'];

/** A category made in the staging admin that takes a seed category's id, then one that takes its slug. */
const CLASHES = [
  {
    key: 'idclash',
    what: 'a category at seed id 1',
    row: "INSERT INTO categories (id, slug, name, sort_order) VALUES (1, 'test-category', 'Test category', 10)",
    error: /Duplicate entry '1' for key '(categories\.)?PRIMARY'/,
    fix: 'DELETE FROM categories WHERE id = 1',
  },
  {
    key: 'slugclash',
    what: "a category with the seed slug 'thermal-cores'",
    row: "INSERT INTO categories (id, slug, name, sort_order) VALUES (5, 'thermal-cores', 'Thermal', 10)",
    error: /Duplicate entry 'thermal-cores' for key '(categories\.)?uq_categories_slug'/,
    fix: 'DELETE FROM categories WHERE id = 5',
  },
];

// ---------- options ----------

const USAGE = 'node scripts/check-migrations.mjs [--engines local|all] [--release] [--lock-new] [--quick] [--keep]';

function options(args) {
  const o = { engines: 'local', release: false, lockNew: false, quick: false, keep: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--engines' || a.startsWith('--engines=')) {
      const v = a === '--engines' ? args[++i] : a.slice('--engines='.length);
      if (v !== 'local' && v !== 'all') return { error: `--engines takes local or all, not ${v ?? 'nothing'}` };
      o.engines = v;
    } else if (a === '--release') o.release = true;
    else if (a === '--lock-new') o.lockNew = true;
    else if (a === '--quick') o.quick = true;
    else if (a === '--keep') o.keep = true;
    else return { error: `unknown option ${a}` };
  }
  if (o.quick && o.lockNew) return { error: '--lock-new freezes files once the database checks pass, and --quick leaves them out' };
  if (o.quick && o.engines === 'all') return { error: '--quick uses no database, so --engines all means nothing with it' };
  return o;
}

const opts = options(process.argv.slice(2));
if (opts.error) {
  console.error(`check:migrations: ${opts.error} (${USAGE})`);
  process.exit(2);
}

// ---------- output ----------

/** It can't run: exit 2, not a failed check. */
class CannotRun extends Error {}

const tally = { passed: 0, failed: 0 };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const grouped = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

function pass(text) {
  tally.passed++;
  console.log(`✓ ${text}`);
}

function fail(text, details = []) {
  tally.failed++;
  console.log(`✗ ${text}`);
  for (const d of details) console.log(`    ${d}`);
}

const note = (text) => console.log(`• ${text}`);

/** One check: ✓ okText when there is no problem, otherwise one ✗ line per problem. */
function report(okText, problems) {
  if (!problems.length) pass(okText);
  else for (const p of problems) fail(p);
}

/** One ✗ line with up to 20 differences under it; all of them go to .migrations-check/<name>.txt when there are more. */
function failDifferences(failText, lines, name) {
  const shown = lines.slice(0, 20);
  if (lines.length > shown.length) {
    const file = `${REPORTS}/${name}.txt`;
    mkdirSync(join(ROOT, REPORTS), { recursive: true });
    writeFileSync(join(ROOT, file), lines.join('\n') + '\n');
    shown.push(`… and ${lines.length - shown.length} more: ${file} lists them all`);
  }
  fail(`${failText}: ${plural(lines.length, 'difference')}`, shown);
}

/** A comparison: ✓ okText when there is no difference, otherwise failDifferences. */
function differences(okText, failText, lines, name) {
  if (lines.length) failDifferences(failText, lines, name);
  else pass(okText);
}

const sha1 = (data) => createHash('sha1').update(data).digest('hex');
const controllerOrder = (a, b) => a.localeCompare(b, 'en', { numeric: true });
const preview = (s) => s.replace(/\s+/g, ' ').trim().slice(0, 80);
/** "001 to 012" for a list of migration names. */
const span = (names) => (names.length ? `${names[0].slice(0, 3)}${names.length > 1 ? ` to ${names.at(-1).slice(0, 3)}` : ''}` : 'none');
const hexOf = (v) => (v === null || v === undefined ? null : Buffer.from(String(v).replace(/\0/g, ''), 'utf8').toString('hex').toUpperCase());
const decoded = (hex) => (hex === null || hex === undefined ? null : Buffer.from(hex, 'hex').toString('utf8'));

/** Two texts, each from where they first differ (or from the start), 80 characters at most: "a" / "b". */
function excerpts(a, b) {
  if (a === null || b === null) return `${a === null ? 'NULL' : JSON.stringify([...a].slice(0, 80).join(''))} / ${b === null ? 'NULL' : JSON.stringify([...b].slice(0, 80).join(''))}`;
  const x = [...a];
  const y = [...b];
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  const from = i < 60 ? 0 : i - 20;
  const show = (chars) => (from ? '…' : '') + JSON.stringify(chars.slice(from, from + 80).join(''));
  return `${show(x)} / ${show(y)}`;
}

// ---------- SQL text ----------

const NAME = '(`(?:[^`]|``)+`|\\w+)';
const unquote = (s) => (s.startsWith('`') ? s.slice(1, -1).replace(/``/g, '`') : s);
/** A statement without the comments in front of it (as sitedb.mjs and the controller's sql.ts read it). */
const lead = (s) => s.replace(/^(\s*\/\*(?!!)[\s\S]*?\*\/)+\s*/, '').trimStart();

/**
 * A statement as the lint reads it: every quoted string emptied (by the splitter's quote rules, so a quote inside a
 * value can't end it early), /* comments *\/ dropped, backtick names kept, and each run of white space made one space.
 */
function blanked(sql) {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === '\\' && c !== '`') j += 2;
        else if (sql[j] === c && sql[j + 1] === c) j += 2;
        else if (sql[j] === c) break;
        else j++;
      }
      out += c === '`' ? sql.slice(i, j + 1) : c + c;
      i = j + 1;
    } else if (c === '/' && sql[i + 1] === '*') {
      const j = sql.indexOf('*/', i + 2);
      i = j < 0 ? sql.length : j + 2;
      out += ' ';
    } else {
      out += c;
      i++;
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** The comma-separated parts of the parenthesised list that opens at `from`, and where it ends; null when it never closes. */
function listAt(s, from) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (c === '(') {
      if (depth++ > 0) cur += c;
    } else if (c === ')') {
      if (--depth === 0) {
        parts.push(cur.trim());
        return { parts, end: i + 1 };
      }
      cur += c;
    } else if (c === ',' && depth === 1) {
      parts.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  return null;
}

/** s split at the commas outside parentheses. */
function splitTop(s) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const c of s) {
    if (c === '(') depth++;
    else if (c === ')') depth--;
    if (c === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

// ---------- 0. port ----------

/** The first place two lists differ, for a message. */
function firstDifference(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (!isDeepStrictEqual(a[i], b[i])) {
      const show = (v) => (v === undefined ? 'nothing' : JSON.stringify(typeof v === 'string' ? preview(v) : v));
      return `item ${i + 1} of ${a.length} / ${b.length}: ${show(a[i])} / ${show(b[i])}`;
    }
  }
  return 'the same items';
}

/** Where the port reads SQL text differently from the controller's sql.ts, or null. */
function portDifference(C, text) {
  const ours = splitSql(text);
  const theirs = C.splitSql(text);
  if (!isDeepStrictEqual(ours, theirs)) return `splitSql differs (${firstDifference(ours, theirs)})`;
  const p = prepareStatements(ours);
  const q = C.prepareStatements(theirs);
  if (!isDeepStrictEqual(p.statements, q.statements)) return `prepareStatements differs (${firstDifference(p.statements, q.statements)})`;
  if (!isDeepStrictEqual(p.notes, q.notes)) return `prepareStatements' notes differ (${firstDifference(p.notes, q.notes)})`;
  const s1 = p.statements.map((s) => isSessionSetting(s));
  const s2 = q.statements.map((s) => C.isSessionSetting(s));
  if (!isDeepStrictEqual(s1, s2)) return `isSessionSetting differs (${firstDifference(s1, s2)})`;
  for (const s of [text, ...ours]) {
    if (sqlString(s) !== C.sqlString(s)) return `sqlString differs on ${JSON.stringify(preview(s))}`;
  }
  return null;
}

function controllerReadable() {
  try {
    accessSync(join(CONTROLLER, 'sql.ts'), constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function portStage(inputs) {
  const pins = [];
  for (const [file, pinned] of Object.entries(PORTED_FROM)) {
    let now;
    try {
      now = sha1(readFileSync(join(CONTROLLER, file)));
    } catch (e) {
      pins.push(`port: the controller's ${file} can't be read (${e.code ?? e.message}), so the port can't be compared with it`);
      continue;
    }
    if (now !== pinned) {
      pins.push(`port: the controller's ${file} changed since scripts/lib/sitedb.mjs was ported (${pinned.slice(0, 7)} → ${now.slice(0, 7)}): compare them, update the port, then its pins`);
    }
  }
  report(`port: ${Object.keys(PORTED_FROM).join(', ')} are as ported (PORTED_FROM in scripts/lib/sitedb.mjs)`, pins);

  const lines = [];
  const wanted = [...Object.entries(CONTROLLER_LINES).map(([file, texts]) => [join(CONTROLLER, file), file, texts]), [CONTROLLER_SHARED, 'shared/src/deploy.ts', [SHARED_LINE]]];
  for (const [path, file, texts] of wanted) {
    let text = '';
    try {
      text = readFileSync(path, 'utf8');
    } catch (e) {
      lines.push(`port: the controller's ${file} can't be read (${e.code ?? e.message})`);
      continue;
    }
    for (const t of texts) if (!text.includes(t)) lines.push(`port: the controller's ${file} no longer has ${t} (the port copies it): compare it with scripts/lib/sitedb.mjs`);
  }
  report("port: the controller's batch limits, data-only test, file order, transaction rule and migrations table are the port's", lines);

  let C;
  try {
    C = await import(pathToFileURL(join(CONTROLLER, 'sql.ts')).href);
  } catch (e) {
    fail(`port: the controller's sql.ts can't be imported (${e.message.split('\n')[0]}), so the port can't be compared with it`);
    return;
  }
  const problems = [];
  for (const { label, text } of inputs) {
    const d = portDifference(C, text);
    if (d) problems.push(`port: ${label}: the port's ${d} from the controller's`);
  }
  const count = (kind) => inputs.filter((i) => i.kind === kind).length;
  report(
    `port: splitSql, prepareStatements, isSessionSetting and sqlString give the controller's results on ${count('case')} sql-cases.json inputs, ` +
      `schema.sql, seed.sql, the ${BASE} schema and seed, and ${plural(count('migration'), 'migration file')}`,
    problems,
  );
}

// ---------- 1. lint ----------

const DDL_LEAD = /^(CREATE|ALTER|DROP|RENAME)\s+TABLE\b|^(CREATE\s+(UNIQUE\s+)?INDEX|DROP\s+INDEX)\b/i;
const GUARDED = /^INSERT INTO (\w+) \([^)]*\) SELECT .+ FROM DUAL WHERE NOT EXISTS \(SELECT 1 FROM \1 WHERE (.+)\)$/;
const TABLE_TAIL = ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
const CREATE_TABLE = new RegExp(`^CREATE\\s+(?:OR\\s+REPLACE\\s+)?(?:TEMPORARY\\s+)?TABLE\\s+(IF\\s+NOT\\s+EXISTS\\s+)?${NAME}(?:\\s*\\.\\s*${NAME})?\\s*`, 'i');
const ALTER_TABLE = new RegExp(`^ALTER\\s+(?:ONLINE\\s+)?(?:IGNORE\\s+)?TABLE\\s+${NAME}(?:\\s*\\.\\s*${NAME})?\\s*`, 'i');
const CREATE_INDEX = new RegExp(`^CREATE\\s+(?:UNIQUE\\s+|FULLTEXT\\s+|SPATIAL\\s+)?INDEX\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${NAME}\\s+(?:USING\\s+\\w+\\s+)?ON\\s+${NAME}(?:\\s*\\.\\s*${NAME})?\\s*`, 'i');
const COLUMN = new RegExp(`^${NAME}\\s+(\\w+)\\s*(?:\\(([^)]*)\\))?(.*)$`, 's');
const NOT_COLUMN = /^(PRIMARY|UNIQUE|KEY|INDEX|CONSTRAINT|FOREIGN|FULLTEXT|SPATIAL|CHECK|LIKE|PERIOD)\b/i;
/** Types that can't have a DEFAULT on MySQL 5.7 (nor on MySQL 8 before 8.0.13). */
const NO_DEFAULT_TYPES = new Set(['TINYTEXT', 'TEXT', 'MEDIUMTEXT', 'LONGTEXT', 'TINYBLOB', 'BLOB', 'MEDIUMBLOB', 'LONGBLOB']);
/** Outside quotes, in schema.sql and the DDL files: what one of MySQL 5.7, MySQL 8.4 or MariaDB 10.4 refuses or reads differently. */
const NOT_PORTABLE = [
  [/\bCHECK\s*\(/i, 'a CHECK constraint (MySQL 5.7 ignores it, MySQL 8 and MariaDB enforce it)'],
  [/\bDEFAULT\s*\(/i, 'an expression default, DEFAULT ( … ) (MySQL 8.0.13 or later only)'],
  [/utf8mb4_0900/i, 'a utf8mb4_0900 collation (MySQL 8 only)'],
  [/\bCREATE\s+OR\s+REPLACE\b/i, 'CREATE OR REPLACE (MariaDB only)'],
  [/\bADD\s+(?:(?:COLUMN|INDEX|KEY|CONSTRAINT|UNIQUE(?:\s+(?:INDEX|KEY))?|FOREIGN\s+KEY|PARTITION)\s+)?IF\s+NOT\s+EXISTS\b/i, 'ADD … IF NOT EXISTS (MariaDB only)'],
  [/\bCREATE\s+(?:UNIQUE\s+|FULLTEXT\s+|SPATIAL\s+)?INDEX\s+IF\s+NOT\s+EXISTS\b/i, 'CREATE INDEX IF NOT EXISTS (MariaDB only)'],
  [/\bDROP\s+(?:(?:COLUMN|INDEX|KEY|FOREIGN\s+KEY|CONSTRAINT|PARTITION)\s+)?IF\s+EXISTS\b/i, 'DROP … IF EXISTS on a column, index or key (MariaDB only)'],
  [/\bRETURNING\b/i, 'RETURNING (MariaDB only)'],
];

/** The tables a data statement names: after a leading UPDATE, and after INTO, FROM and JOIN (DUAL aside). */
function tablesNamed(b) {
  const out = new Set();
  const update = new RegExp(`^UPDATE\\s+(?:LOW_PRIORITY\\s+)?(?:IGNORE\\s+)?${NAME}`, 'i').exec(b);
  if (update) out.add(unquote(update[1]));
  for (const m of b.matchAll(new RegExp(`\\b(?:INTO|FROM|JOIN)\\s+${NAME}`, 'gi'))) {
    const t = unquote(m[1]);
    if (t.toUpperCase() !== 'DUAL') out.add(t);
  }
  return out;
}

/** The columns a NOT EXISTS guard tests, in order ("a = 1 AND b IS NULL" → a, b), or null when it isn't such a list. */
function guardColumns(where) {
  const cols = [];
  for (const part of where.split(' AND ')) {
    const m = /^(\w+) (?:= .+|IS NULL)$/.exec(part);
    if (!m) return null;
    cols.push(m[1]);
  }
  return cols;
}

/** The problems of one data file: one batch, guarded INSERTs with the identity, no silent skips, known tables only. */
function lintData(f, tables) {
  const problems = [];
  const batch = batchProblem(f.name, f.statements);
  if (batch) problems.push(batch);
  f.statements.forEach((s, i) => {
    const at = `${f.name}: statement ${i + 1} (${preview(s)})`;
    const b = blanked(s);
    if (/^INSERT\s+IGNORE\b/i.test(b)) problems.push(`${at}: INSERT IGNORE skips a clashing row without a word: use INSERT … SELECT … FROM DUAL WHERE NOT EXISTS`);
    else if (/^REPLACE\b/i.test(b)) problems.push(`${at}: REPLACE deletes the row it replaces, with whatever refers to it: use INSERT … SELECT … FROM DUAL WHERE NOT EXISTS`);
    else if (/^INSERT\b/i.test(b)) {
      const m = GUARDED.exec(b);
      if (!m) {
        problems.push(`${at}: not INSERT INTO t (…) SELECT … FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM t WHERE …), so it can't run a second time`);
      } else if (IDENTITY[m[1]]) {
        const cols = guardColumns(m[2]);
        const want = IDENTITY[m[1]];
        if (!cols || cols.join(',') !== want.join(',')) {
          problems.push(`${at}: its guard tests ${cols ? cols.join(', ') : JSON.stringify(m[2].slice(0, 60))}; the identity of ${m[1]} is ${want.join(', ')} (IDENTITY in scripts/lib/seed-sql.mjs)`);
        }
      }
    }
    if (/\bON\s+DUPLICATE\s+KEY\s+UPDATE\b/i.test(b)) problems.push(`${at}: ON DUPLICATE KEY UPDATE overwrites a row made on the server: guard the INSERT with NOT EXISTS instead`);
    if (/^UPDATE\s+(?:LOW_PRIORITY\s+)?IGNORE\b/i.test(b) || /^DELETE\s+(?:LOW_PRIORITY\s+)?(?:QUICK\s+)?IGNORE\b/i.test(b)) {
      problems.push(`${at}: IGNORE turns errors into warnings nobody reads`);
    }
    if (/^(UPDATE|DELETE)\b/i.test(b) && !/\bWHERE\b/i.test(b)) problems.push(`${at}: without WHERE it changes every row`);
    if (/\bRETURNING\b/i.test(b)) problems.push(`${at}: RETURNING is MariaDB only`);
    if (new RegExp(`\\b${MIGRATIONS_TABLE}\\b`).test(b)) problems.push(`${at}: it names ${MIGRATIONS_TABLE}, which only the controller writes`);
    for (const t of tablesNamed(b)) {
      if (t !== MIGRATIONS_TABLE && !tables.has(t)) problems.push(`${at}: ${t} isn't a table ${SCHEMA} creates`);
    }
  });
  return problems;
}

/** A column definition's facts: name, type, length, the rest (with an inline key made an index). */
function columnDefinition(def, table, facts) {
  const m = COLUMN.exec(def);
  if (!m) return;
  const col = { table, name: unquote(m[1]), type: m[2].toUpperCase(), length: /^\s*\d+\s*$/.test(m[3] ?? '') ? Number(m[3]) : null, rest: m[4] };
  facts.columns.push(col);
  if (/\bPRIMARY\s+KEY\b|\bUNIQUE\b|\bKEY\b/i.test(col.rest)) facts.indexes.push({ table, label: `${col.name} (inline key)`, columns: [{ name: col.name, prefix: null }] });
}

/** A key or constraint definition's facts: the index and its columns, or the foreign key's name. */
function keyDefinition(def, table, facts) {
  let d = def;
  let symbol = null;
  const c = new RegExp(`^CONSTRAINT(?:\\s+(?!(?:PRIMARY|UNIQUE|FOREIGN|CHECK)\\b)${NAME})?\\s+`, 'i').exec(d);
  if (c) {
    symbol = c[1] ? unquote(c[1]) : null;
    d = d.slice(c[0].length);
  }
  if (/^FOREIGN\s+KEY\b/i.test(d)) {
    if (symbol) facts.fks.push({ table, name: symbol });
    return;
  }
  const k = /^(PRIMARY\s+KEY|UNIQUE(?:\s+(?:KEY|INDEX))?|KEY|INDEX)\b/i.exec(d);
  const open = d.indexOf('(');
  if (!k || open < 0) return;
  const list = listAt(d, open);
  if (!list) return;
  const columns = list.parts.map((p) => new RegExp(`^${NAME}\\s*(?:\\((\\d+)\\))?`).exec(p)).filter(Boolean).map((m) => ({ name: unquote(m[1]), prefix: m[2] ? Number(m[2]) : null }));
  facts.indexes.push({ table, label: d.slice(0, open).trim() || k[1], columns });
}

/** What the DDL rules need from one statement (blanked): the table, its column definitions, indexes and foreign key names. */
function ddlFacts(b) {
  const facts = { create: false, ifNotExists: false, table: null, columns: [], indexes: [], fks: [] };
  let m = CREATE_TABLE.exec(b);
  if (m) {
    facts.create = true;
    facts.ifNotExists = Boolean(m[1]);
    facts.table = unquote(m[3] ?? m[2]);
    const list = b[m[0].length] === '(' ? listAt(b, m[0].length) : null;
    for (const def of list?.parts ?? []) {
      if (NOT_COLUMN.test(def)) keyDefinition(def, facts.table, facts);
      else columnDefinition(def, facts.table, facts);
    }
    return facts;
  }
  if ((m = ALTER_TABLE.exec(b))) {
    facts.table = unquote(m[2] ?? m[1]);
    for (const spec of splitTop(b.slice(m[0].length))) {
      let s;
      if ((s = /^ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?\(/i.exec(spec))) {
        for (const def of listAt(spec, s[0].length - 1)?.parts ?? []) columnDefinition(def, facts.table, facts);
      } else if (/^ADD\s+(?:CONSTRAINT|PRIMARY|UNIQUE|KEY|INDEX|FULLTEXT|SPATIAL|FOREIGN|CHECK)\b/i.test(spec)) {
        keyDefinition(spec.replace(/^ADD\s+/i, ''), facts.table, facts);
      } else if ((s = /^(?:ADD|MODIFY)\s+(?:COLUMN\s+)?(?:IF\s+(?:NOT\s+)?EXISTS\s+)?/i.exec(spec))) {
        columnDefinition(spec.slice(s[0].length), facts.table, facts);
      } else if ((s = new RegExp(`^CHANGE\\s+(?:COLUMN\\s+)?(?:IF\\s+EXISTS\\s+)?${NAME}\\s+`, 'i').exec(spec))) {
        columnDefinition(spec.slice(s[0].length), facts.table, facts);
      }
    }
    return facts;
  }
  if ((m = CREATE_INDEX.exec(b))) {
    facts.table = unquote(m[3] ?? m[2]);
    const list = b[m[0].length] === '(' ? listAt(b, m[0].length) : null;
    const columns = (list?.parts ?? []).map((p) => new RegExp(`^${NAME}\\s*(?:\\((\\d+)\\))?`).exec(p)).filter(Boolean).map((c) => ({ name: unquote(c[1]), prefix: c[2] ? Number(c[2]) : null }));
    if (!/^CREATE\s+(?:FULLTEXT|SPATIAL)\b/i.test(b)) facts.indexes.push({ table: facts.table, label: `index ${unquote(m[1])}`, columns });
  }
  return facts;
}

/**
 * The DDL rules, on schema.sql's statements and on each DDL file's: CREATE TABLE IF NOT EXISTS (files only) with the
 * InnoDB / utf8mb4_unicode_ci tail, nothing one engine lacks, no TEXT default, no column named lead, keys within 191
 * characters, and each foreign key name on one table only.
 */
function lintDdl(sources) {
  const problems = [];
  const types = new Map(); // table -> column -> { type, length }, from schema.sql, then the files in order
  const parsed = sources.map((src) =>
    src.statements.map((s) => {
      const facts = ddlFacts(blanked(s));
      for (const c of facts.columns) {
        if (!types.has(c.table)) types.set(c.table, new Map());
        types.get(c.table).set(c.name, c);
      }
      return { s, facts };
    }),
  );
  const fkTables = new Map(); // foreign key name -> table -> where
  sources.forEach((src, k) => {
    parsed[k].forEach(({ s, facts }, i) => {
      const at = `${src.label}: statement ${i + 1} (${preview(s)})`;
      const b = blanked(s);
      if (facts.create) {
        if (src.migration && !facts.ifNotExists) problems.push(`${at}: CREATE TABLE without IF NOT EXISTS stops a second run`);
        if (!s.trimEnd().endsWith(TABLE_TAIL)) problems.push(`${at}: a CREATE TABLE ends with "${TABLE_TAIL}"`);
      }
      for (const [re, what] of NOT_PORTABLE) if (re.test(b)) problems.push(`${at}: ${what}`);
      for (const c of facts.columns) {
        if (c.type === 'JSON') problems.push(`${at}: ${c.name} is JSON (MariaDB 10.4 and MySQL 5.7 store it differently): use TEXT, as schema.sql does`);
        if (NO_DEFAULT_TYPES.has(c.type) && /\bDEFAULT\b/i.test(c.rest)) problems.push(`${at}: ${c.name} is ${c.type} with a DEFAULT, which MySQL 5.7 refuses`);
        if (c.name.toLowerCase() === 'lead') problems.push(`${at}: a column named lead (a reserved word in MySQL 8)`);
      }
      for (const ix of facts.indexes) {
        for (const col of ix.columns) {
          const own = facts.columns.find((c) => c.name === col.name);
          const def = own ?? types.get(ix.table)?.get(col.name);
          if (!def || (def.type !== 'VARCHAR' && def.type !== 'CHAR')) continue;
          const length = col.prefix ?? def.length;
          if (length > 191) problems.push(`${at}: ${ix.table}.${col.name} is ${def.type}(${def.length}) in ${ix.label}: a key column may hold 191 characters at most (767 bytes in utf8mb4 on MySQL 5.7)`);
        }
      }
      for (const fk of facts.fks) {
        const key = fk.name.toLowerCase();
        if (!fkTables.has(key)) fkTables.set(key, new Map());
        if (!fkTables.get(key).has(fk.table)) fkTables.get(key).set(fk.table, src.label);
      }
    });
  });
  for (const [name, tables] of fkTables) {
    if (tables.size > 1) problems.push(`the foreign key name ${name} is on ${[...tables].map(([t, where]) => `${t} (${where})`).join(' and ')}: a foreign key's name must be unique in the database`);
  }
  return { problems, tables: types.size, fks: fkTables.size };
}

/**
 * Reads database/migrations: every entry, and for each .sql file (as the controller picks them) its bytes, text,
 * statements and kind. Nothing is checked here.
 */
function readMigrations() {
  const dir = join(ROOT, MIGRATIONS);
  if (!existsSync(dir)) return { entries: [], files: [] };
  const entries = readdirSync(dir, { withFileTypes: true })
    .map((d) => ({ name: d.name, isFile: d.isFile() }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const files = entries
    .filter((e) => e.isFile && /\.sql$/i.test(e.name))
    .map((e) => {
      const buf = readFileSync(join(dir, e.name));
      let text = null;
      try {
        text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf);
      } catch {
        /* reported by the lint */
      }
      const r = textStatements(text ?? buf.toString('utf8'));
      const kind = isDataOnly(r.statements) ? 'data' : r.statements.length && r.statements.every((s) => DDL_LEAD.test(lead(s))) ? 'ddl' : null;
      return { name: e.name, valid: MIGRATION_NAME.test(e.name), buf, text, statements: r.statements, notes: r.notes, kind, sha1: sha1(buf) };
    })
    .sort((a, b) => controllerOrder(a.name, b.name));
  return { entries, files };
}

/** Each planned group: 'complete' when all its files are there, 'none' when none is, 'partial' otherwise. */
function groupStates(files) {
  const names = new Set(files.map((f) => f.name));
  const out = {};
  for (const group of GROUPS) {
    const planned = MIGRATION_PLAN.filter((f) => f.group === group).map((f) => f.name);
    const there = planned.filter((n) => names.has(n));
    out[group] = { planned, there, state: there.length === planned.length ? 'complete' : there.length ? 'partial' : 'none' };
  }
  return out;
}

function lintStage({ entries, files }, schemaText, groups) {
  const where = (name) => `${MIGRATIONS}/${name}`;

  // Names: what the controller picks up, in the order it runs them.
  const names = [];
  for (const e of entries) {
    if (e.name === '.gitkeep' && e.isFile) continue;
    if (!e.isFile) names.push(`${where(e.name)} isn't a file: only numbered .sql files (and .gitkeep) go in ${MIGRATIONS}`);
    else if (!MIGRATION_NAME.test(e.name)) {
      names.push(
        `${where(e.name)}: not a migration name (three digits, then lowercase words joined by _, then .sql, e.g. 013_news_redirects.sql): ` +
          (/\.sql$/i.test(e.name) ? 'the controller would run it, in an order nobody planned' : 'the controller would leave it out without a word'),
      );
    }
  }
  const valid = files.filter((f) => f.valid);
  const numbers = valid.map((f) => Number(f.name.slice(0, 3)));
  valid.forEach((f, i) => {
    if (i > 0 && numbers[i] === numbers[i - 1]) names.push(`${where(f.name)} has the number of ${valid[i - 1].name}: each number once`);
    else if (numbers[i] !== (i > 0 ? numbers[i - 1] : 0) + 1) names.push(`${where(f.name)}: the number after ${i > 0 ? valid[i - 1].name.slice(0, 3) : '000'} is ${String((i > 0 ? numbers[i - 1] : 0) + 1).padStart(3, '0')}: numbers run without a gap`);
    const planned = MIGRATION_PLAN.find((p) => p.name.slice(0, 3) === f.name.slice(0, 3));
    if (planned && planned.name !== f.name) names.push(`${where(f.name)} takes the number MIGRATION_PLAN gives ${planned.name} (scripts/lib/seed-sql.mjs)`);
  });
  const byName = valid.map((f) => f.name).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (byName.join('\n') !== valid.map((f) => f.name).join('\n')) names.push(`${MIGRATIONS}: the controller's order (${valid.map((f) => f.name).join(', ')}) isn't the names' order`);
  const span = valid.length ? `${valid[0].name.slice(0, 3)} to ${valid.at(-1).name.slice(0, 3)}` : '';
  report(files.length ? `lint: names: ${plural(files.length, 'migration file')}, ${span}, numbered without a gap` : 'lint: names: no migration files yet', names);
  if (!files.length) {
    const ddl = lintDdl([{ label: SCHEMA, statements: textStatements(schemaText).statements, migration: false }]);
    report(`lint: ${SCHEMA}: DDL every engine runs (${ddl.tables} tables, ${plural(ddl.fks, 'foreign key name')})`, ddl.problems);
    report('lint: groups: neither the catalogue nor the news migrations are written yet', []);
    return;
  }

  // Bytes and statements.
  const texts = [];
  for (const f of files) {
    const at = where(f.name);
    if (f.buf.length >= 3 && f.buf[0] === 0xef && f.buf[1] === 0xbb && f.buf[2] === 0xbf) texts.push(`${at} starts with a byte order mark`);
    if (f.text === null) texts.push(`${at} isn't valid UTF-8`);
    if (f.buf.includes(0x0d)) texts.push(`${at} has a carriage return: lines end with LF only`);
    if (f.buf.includes(0)) texts.push(`${at} has a NUL byte`);
    if (f.buf.at(-1) !== 0x0a) texts.push(`${at} doesn't end with a newline`);
    if (f.text === null) continue;
    if (f.notes.length) texts.push(`${at}: the controller would change it: ${f.notes.join(' ')}`);
    if (!f.statements.length) texts.push(`${at} has no statement`);
    if (/^[ \t]*DELIMITER[ \t]/im.test(f.text)) texts.push(`${at} has a line starting with DELIMITER, which the controller's splitter takes as a client command`);
    if (f.text.includes('/*!')) texts.push(`${at} has a "/*!" comment, which MySQL runs and the controller's lead() reads differently`);
    f.statements.forEach((s, i) => {
      if (isSessionSetting(s)) texts.push(`${at}: statement ${i + 1} (${preview(s)}) is a session setting, which the controller sends again with every batch: a migration may not need one`);
      const bytes = Buffer.byteLength(s);
      if (bytes > STATEMENT_MAX_BYTES) texts.push(`${at}: statement ${i + 1} is ${grouped(bytes)} bytes, more than the ${grouped(STATEMENT_MAX_BYTES)} a statement may hold`);
    });
  }
  report('lint: bytes and statements: UTF-8 without BOM, CR or NUL, a final newline; no DELIMITER, /*! or SET; each statement within 256 KiB', texts);

  // Kind, then the rules of each kind.
  const kinds = [];
  for (const f of files) {
    if (f.text === null || !f.statements.length || f.kind) continue;
    const odd = f.statements.findIndex((s) => !/^(INSERT|REPLACE|UPDATE|DELETE)\b/i.test(lead(s)) && !DDL_LEAD.test(lead(s)));
    if (odd >= 0) {
      kinds.push(`${where(f.name)}: statement ${odd + 1} (${preview(f.statements[odd])}) is neither a data change (INSERT, UPDATE, DELETE) nor a table change (CREATE, ALTER, DROP or RENAME TABLE; CREATE or DROP INDEX)`);
    } else kinds.push(`${f.name} mixes data and schema changes: split it into two files`);
  }
  const tables = new Set(schemaTables(schemaText));
  const data = files.filter((f) => f.kind === 'data');
  kinds.push(...data.flatMap((f) => lintData(f, tables)));
  report(`lint: data files (${data.length}): each one controller batch; every INSERT guarded by its identity; no IGNORE, REPLACE or upsert; only schema.sql's tables`, kinds);

  const ddlFiles = files.filter((f) => f.kind === 'ddl');
  const ddl = lintDdl([
    { label: SCHEMA, statements: textStatements(schemaText).statements, migration: false },
    ...ddlFiles.map((f) => ({ label: where(f.name), statements: f.statements, migration: true })),
  ]);
  const ddlNames = [SCHEMA, ...ddlFiles.map((f) => f.name)];
  report(`lint: DDL every engine runs, in ${ddlNames.join(', ')} (${ddl.tables} tables, ${plural(ddl.fks, 'foreign key name')})`, ddl.problems);

  // Groups: whole or absent, and 004 the news tables of schema.sql.
  const whole = [];
  for (const group of GROUPS) {
    const g = groups[group];
    if (g.state !== 'partial') continue;
    const missing = g.planned.filter((n) => !g.there.includes(n));
    whole.push(`${MIGRATIONS}: the ${group} group is partly there (${g.there.join(', ')}; missing ${missing.join(', ')}): restore the missing files from git`);
  }
  const ddlPlan = MIGRATION_PLAN.filter((p) => p.kind === 'ddl');
  for (const p of ddlPlan) {
    const f = files.find((x) => x.name === p.name);
    if (!f || f.text === null) continue;
    // A later DDL file that touches one of its tables changes schema.sql's copy too: that table is no longer compared.
    const later = ddlFiles.filter((x) => controllerOrder(x.name, p.name) > 0).flatMap((x) => x.statements.map(blanked));
    const touched = new Set(p.tables.filter((t) => later.some((b) => new RegExp(`\\b${t}\\b`).test(b))));
    const expected = new Map();
    for (const s of textStatements(schemaText).statements) {
      const m = /^CREATE TABLE (\w+)\s*\(/.exec(s);
      if (m && p.tables.includes(m[1])) expected.set(m[1], 'CREATE TABLE IF NOT EXISTS ' + s.slice('CREATE TABLE '.length));
    }
    const actual = new Map();
    for (const s of f.statements) {
      const m = /^CREATE TABLE IF NOT EXISTS (\w+)\s*\(/.exec(s);
      if (m) actual.set(m[1], s);
      else whole.push(`${where(p.name)}: ${preview(s)}: it holds only the news tables' CREATE TABLE IF NOT EXISTS`);
    }
    for (const t of p.tables) {
      if (touched.has(t)) continue;
      if (!expected.has(t)) whole.push(`${SCHEMA} has no CREATE TABLE ${t}, which ${p.name} creates`);
      else if (!actual.has(t)) whole.push(`${where(p.name)} doesn't create ${t}`);
      else if (actual.get(t) !== expected.get(t)) whole.push(`${where(p.name)}: ${t} isn't ${SCHEMA}'s CREATE TABLE with IF NOT EXISTS (${excerpts(actual.get(t), expected.get(t))})`);
    }
    for (const t of actual.keys()) if (!p.tables.includes(t)) whole.push(`${where(p.name)} creates ${t}, which MIGRATION_PLAN doesn't give it`);
    if (touched.size) note(`${p.name}: ${[...touched].join(', ')} changed by a later file, so not compared with ${SCHEMA}`);
  }
  const state = (g) => (g.state === 'complete' ? `written (${g.planned[0].slice(0, 3)} to ${g.planned.at(-1).slice(0, 3)})` : g.state === 'none' ? 'not written yet' : 'partly there');
  const ddlNote = ddlPlan.some((p) => files.some((f) => f.name === p.name)) ? `; ${ddlPlan.map((p) => p.name).join(', ')} is ${SCHEMA}'s news tables` : '';
  report(`lint: groups: catalogue ${state(groups.catalogue)}, news ${state(groups.news)}${ddlNote}`, whole);
}

// ---------- 2. lock ----------

/** Whether a Deploy commit held the file: changing a migration that ran on staging or live is worse than one that never left. */
function deployedNote(name) {
  const path = `${MIGRATIONS}/${name}`;
  const log = spawnSync('git', ['log', '--format=%H%x09%s', '--grep=^Deploy to '], { cwd: ROOT, encoding: 'utf8' });
  if (log.status === 0) {
    for (const line of log.stdout.split('\n').filter(Boolean)) {
      const [hash, subject] = line.split('\t');
      if (spawnSync('git', ['cat-file', '-e', `${hash}:${path}`], { cwd: ROOT, stdio: 'ignore' }).status === 0) return ` (it was in Deploy commit ${hash.slice(0, 7)} "${subject}")`;
    }
  }
  return ' (no Deploy commit has it; a Deploy from a clean tree leaves none, so that is no proof)';
}

/** Checks the lock against the files; returns the files it doesn't list (for --lock-new). */
function lockStage(files) {
  let lock;
  try {
    lock = readLock(ROOT);
  } catch (e) {
    fail(`lock: ${e.message}`);
    return [];
  }
  const problems = [];
  const listed = [...lock.keys()];
  for (let i = 1; i < listed.length; i++) {
    if (controllerOrder(listed[i - 1], listed[i]) >= 0) problems.push(`${LOCK_FILE} lists ${listed[i]} after ${listed[i - 1]}: it keeps the controller's order`);
  }
  for (const [name, frozen] of lock) {
    const f = files.find((x) => x.name === name);
    if (!f) problems.push(`${name} is in ${LOCK_FILE} but missing${deployedNote(name)}: restore it from git.`);
    else if (f.sha1 !== frozen) {
      problems.push(
        `${MIGRATIONS}/${name} changed after it was frozen (lock ${frozen.slice(0, 7)}, file ${f.sha1.slice(0, 7)})${deployedNote(name)}: ` +
          `migrations are never edited once shipped. git checkout -- ${MIGRATIONS}/${name}, and put the change in a new numbered file.`,
      );
    }
  }
  // A file without a migration name can't be frozen (the lint says what to do with it).
  const unlisted = files.filter((f) => f.valid && !lock.has(f.name));
  for (const f of unlisted) {
    if (opts.lockNew) note(`${f.name} isn't frozen yet: --lock-new freezes it once every check has passed`);
    else problems.push(`${f.name} isn't frozen: once it is final, run npm run check:migrations -- --lock-new`);
  }
  const frozen = files.filter((f) => lock.has(f.name)).length;
  report(lock.size || files.length ? `lock: ${plural(frozen, 'file')} frozen in ${LOCK_FILE}, none changed or missing` : `lock: no migration files and no ${LOCK_FILE} yet`, problems);
  return unlisted;
}

/** --release: every planned group written. The news group waits for all 132 translation files. */
async function releaseStage(groups) {
  const problems = [];
  if (groups.catalogue.state !== 'complete') problems.push('release: catalogue migrations are not written yet (npm run seed -- --migrations writes them)');
  if (groups.news.state !== 'complete') {
    let why;
    try {
      const { newsRows } = await import('./lib/seed-news-rows.mjs');
      const news = newsRows({ translations: true, root: ROOT });
      if (news.state === 'absent') why = "content/news isn't converted yet";
      else if (news.missing.length) why = `${news.missing.length} of ${news.stats.translations + news.missing.length} translation files missing`;
      else why = 'every translation file is there: npm run seed -- --migrations writes them';
    } catch (e) {
      why = e.message;
    }
    problems.push(`release: news migrations are not written yet (${why})`);
  }
  report(`release: every planned migration group is written (${MIGRATION_PLAN[0].name} to ${MIGRATION_PLAN.at(-1).name})`, problems);
}

// ---------- 3-9. databases ----------

/**
 * Every base table of the database: its CREATE TABLE, columns (with their types), primary key and rows, each value
 * as HEX(CAST(value AS CHAR CHARACTER SET utf8mb4)) and NULL as null. With omitNews, the news_* tables and the
 * news_revision setting are left out.
 */
function snapshot(target, label, { omitNews = false } = {}) {
  const meta = query(
    target,
    [
      "SELECT 'rb:tables'",
      "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'",
      "SELECT 'rb:columns'",
      'SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, ORDINAL_POSITION',
      "SELECT 'rb:pk'",
      "SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND INDEX_NAME = 'PRIMARY' ORDER BY TABLE_NAME, SEQ_IN_INDEX",
    ].join(';\n'),
  );
  const tables = new Map();
  let part = null;
  for (const row of meta) {
    if (row.length === 1 && /^rb:\w+$/.test(row[0] ?? '')) part = row[0];
    else if (part === 'rb:tables' && !(omitNews && row[0].startsWith('news_'))) tables.set(row[0], { create: '', cols: [], types: [], pk: [], rows: [] });
    else if (part === 'rb:columns' && tables.has(row[0])) {
      tables.get(row[0]).cols.push(row[1]);
      tables.get(row[0]).types.push(String(row[2]).toLowerCase());
    } else if (part === 'rb:pk' && tables.has(row[0])) tables.get(row[0]).pk.push(row[1]);
  }
  const names = [...tables.keys()].sort();
  if (names.length) {
    const sql = names.flatMap((t) => {
      const x = tables.get(t);
      const order = x.pk.length ? x.pk.map(ident).join(', ') : x.cols.map((_, i) => i + 1).join(', ');
      const values = x.cols.map((c) => `HEX(CAST(${ident(c)} AS CHAR CHARACTER SET utf8mb4))`).join(', ');
      return [`SELECT 'rb:t:${t}'`, `SHOW CREATE TABLE ${ident(t)}`, `SELECT ${values} FROM ${ident(t)} ORDER BY ${order}`];
    });
    let cur = null;
    let createNext = false;
    for (const row of query(target, sql.join(';\n'))) {
      if (row.length === 1 && typeof row[0] === 'string' && row[0].startsWith('rb:t:')) {
        cur = tables.get(row[0].slice(5));
        createNext = true;
      } else if (createNext) {
        cur.create = row[1];
        createNext = false;
      } else cur.rows.push(row);
    }
  }
  if (omitNews && tables.has('settings')) {
    const s = tables.get('settings');
    const at = s.cols.indexOf('name');
    s.rows = s.rows.filter((r) => decoded(r[at]) !== 'news_revision');
  }
  return { label, tables };
}

/** The snapshot with only the named tables. */
const only = (snap, names) => ({ label: snap.label, tables: new Map([...snap.tables].filter(([t]) => names.includes(t))) });

/** A setting's value in a snapshot, or undefined when the row isn't there. */
function setting(snap, name) {
  const s = snap.tables.get('settings');
  if (!s) return undefined;
  const at = s.cols.indexOf('name');
  const row = s.rows.find((r) => decoded(r[at]) === name);
  return row ? decoded(row[s.cols.indexOf('value')]) : undefined;
}

const IGNORED_COLUMNS = { [MIGRATIONS_TABLE]: ['applied_at'], settings: ['updated_at'] };
const IGNORED_SETTINGS = new Set(['ip_secret', 'enquiry_purged_on']);
const REVISIONS = new Set(['catalog_revision', 'news_revision']);

/** The rows of one table that differ, compared by primary key. */
function rowDifferences(t, x, y, a, b, o) {
  const lines = [];
  const keys = x.pk.length ? x.pk.map((c) => x.cols.indexOf(c)) : x.cols.map((_, i) => i);
  const ignored = new Set((IGNORED_COLUMNS[t] ?? []).map((c) => x.cols.indexOf(c)));
  const keyOf = (r) => keys.map((i) => r[i] ?? 'NULL').join(',');
  const named = (r) => keys.map((i) => `${x.cols[i]}=${decoded(r[i]) ?? 'NULL'}`).join(', ');
  const nameAt = t === 'settings' ? x.cols.indexOf('name') : -1;
  const valueAt = t === 'settings' ? x.cols.indexOf('value') : -1;
  const settingOf = (r) => (nameAt >= 0 ? decoded(r[nameAt]) : null);
  const skipped = (r) => IGNORED_SETTINGS.has(settingOf(r));
  const theirs = new Map(y.rows.filter((r) => !skipped(r)).map((r) => [keyOf(r), r]));
  for (const r of x.rows) {
    if (skipped(r)) continue;
    const k = keyOf(r);
    const s = theirs.get(k);
    if (!s) {
      lines.push(`${t} (${named(r)}): only in ${a}`);
      continue;
    }
    theirs.delete(k);
    r.forEach((v, i) => {
      if (ignored.has(i) || keys.includes(i)) return;
      if (i === valueAt && REVISIONS.has(settingOf(r))) {
        if (o.ignoreRevisionValues) return;
        if (o.bumped) {
          const want = String(Number(decoded(v)) + 1);
          if (decoded(s[i]) !== want) lines.push(`${t} (${named(r)}): value is ${decoded(s[i]) ?? 'NULL'} in ${b}, not ${want} (one more than in ${a})`);
          return;
        }
      }
      if (v !== s[i]) lines.push(`${t} (${named(r)}): ${x.cols[i]} differs (${excerpts(decoded(v), decoded(s[i]))})`);
    });
  }
  for (const r of theirs.values()) lines.push(`${t} (${named(r)}): only in ${b}`);
  return lines;
}

/**
 * Where two snapshots differ: table names, CREATE TABLE text (AUTO_INCREMENT=n left out when o.autoIncrement is
 * false), rows by primary key. _rebuildly_migrations.applied_at, settings.updated_at and the ip_secret and
 * enquiry_purged_on rows never count; the revision values don't with o.ignoreRevisionValues, and with o.bumped they
 * must be one more in b.
 */
function compare(a, b, o = {}) {
  const lines = [];
  const strip = (s) => (o.autoIncrement === false ? s.replace(/AUTO_INCREMENT=\d+ /, '') : s);
  for (const t of [...new Set([...a.tables.keys(), ...b.tables.keys()])].sort()) {
    const x = a.tables.get(t);
    const y = b.tables.get(t);
    if (!x || !y) {
      lines.push(`${t}: only in ${x ? a.label : b.label}`);
      continue;
    }
    if (strip(x.create) !== strip(y.create)) lines.push(`${t}: CREATE TABLE differs (${excerpts(strip(x.create), strip(y.create))})`);
    if (x.cols.join(',') !== y.cols.join(',') || x.pk.join(',') !== y.pk.join(',')) {
      lines.push(`${t}: columns differ (${x.cols.join(', ')} / ${y.cols.join(', ')})`);
      continue;
    }
    lines.push(...rowDifferences(t, x, y, a.label, b.label, o));
  }
  return lines;
}

/** Throws with the controller's kind of message when a statement fails. */
function load(target, statements, what) {
  const r = exec(target, statements);
  if (r.error) throw new Error(`${what} failed at statement ${r.done + 1} of ${statements.length}: ${r.error} (${preview(statements[r.done])})`);
}

/** applyPending, which must apply every pending file. */
function apply(target, project, what) {
  const r = applyPending(target, project);
  if (r.failed) {
    const f = r.failed;
    throw new Error(`${what}: ${f.name} failed at statement ${f.statement} of ${f.of}: ${f.error} (${f.sql})`);
  }
  return r.applied;
}

const pidAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};

const made = []; // { root, name }: scratch databases to drop
const started = []; // containers to remove

/** Drops this run's databases and removes its containers, unless --keep. */
function cleanup() {
  if (opts.keep) {
    if (made.length || started.length) {
      const dbs = [...new Set(made.map((m) => m.root.container))].map((c) => `erglon_chk_${process.pid}_* in ${c}`);
      note(`kept for inspection: ${[...dbs, ...started].join(', ')}; the next run removes them`);
    }
    made.length = 0;
    started.length = 0;
    return;
  }
  for (const { root, name } of made.splice(0)) {
    try {
      exec(root, [`DROP DATABASE IF EXISTS ${ident(name)}`]);
    } catch {
      /* the container is gone, and the database with it */
    }
  }
  for (const c of started.splice(0)) removeContainer(c);
}

/** A new empty scratch database on the engine, as a target for exec and query. */
function scratch(engine, scenario) {
  const name = `erglon_chk_${process.pid}_${scenario}`;
  const charset = engine.local ? ' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci' : '';
  load(engine.root, [`DROP DATABASE IF EXISTS ${ident(name)}`, `CREATE DATABASE ${ident(name)}${charset}`], `creating ${name}`);
  made.push({ root: engine.root, name });
  return { ...engine.root, database: name };
}

function dropScratch(target) {
  if (opts.keep) return;
  exec({ ...target, database: '' }, [`DROP DATABASE IF EXISTS ${ident(target.database)}`]);
  const i = made.findIndex((m) => m.root.container === target.container && m.name === target.database);
  if (i >= 0) made.splice(i, 1);
}

/** Drops scratch databases and removes containers that earlier runs left (--keep, or a run that was stopped). */
function removeLeftovers() {
  for (const [db] of query(ROOT_DB, 'SHOW DATABASES')) {
    const m = /^erglon_chk_(\d+)_/.exec(db);
    if (m && !pidAlive(Number(m[1]))) exec(ROOT_DB, [`DROP DATABASE IF EXISTS ${ident(db)}`]);
  }
  const r = spawnSync('docker', ['ps', '-a', '--filter', 'name=erglon-chk-', '--format', '{{.Names}}'], { encoding: 'utf8' });
  for (const name of (r.stdout ?? '').split('\n')) {
    const m = /^erglon-chk-[a-z0-9]+-(\d+)$/.exec(name.trim());
    if (m && !pidAlive(Number(m[1]))) removeContainer(name.trim());
  }
}

/** erglon-db running and healthy, started by docker compose when it isn't. */
function localEngine() {
  if (spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8' }).status !== 0) {
    throw new CannotRun("Docker is unavailable (docker info failed): the database checks need it. npm run check:migrations -- --quick runs the others");
  }
  const health = () => spawnSync('docker', ['inspect', '-f', '{{.State.Running}} {{if .State.Health}}{{.State.Health.Status}}{{end}}', 'erglon-db'], { encoding: 'utf8' }).stdout?.trim();
  if (health() !== 'true healthy') {
    try {
      ensureDbContainer();
    } catch (e) {
      throw new CannotRun(`erglon-db does not start (docker compose up -d --wait): ${String(e.stderr || e.message).trim().slice(0, 400)}`);
    }
  }
  let version;
  try {
    version = query(ROOT_DB, 'SELECT VERSION()')[0][0];
  } catch (e) {
    throw new CannotRun(`erglon-db doesn't take the root login: ${e.message}`);
  }
  return { key: 'local', label: 'MariaDB 10.6', version, local: true, root: ROOT_DB };
}

/** One of the other engines in a fresh container, pulled first when its image is missing, once it takes connections. */
async function otherEngine(e) {
  const container = `erglon-chk-${e.key}-${process.pid}`;
  if (spawnSync('docker', ['image', 'inspect', e.image], { stdio: 'ignore' }).status !== 0) {
    note(`pulling ${e.image}`);
    const p = spawnSync('docker', ['pull', '-q', e.image], { encoding: 'utf8' });
    if (p.status !== 0) throw new CannotRun(`the image ${e.image} can't be pulled: ${(p.stderr || p.stdout || '').trim().slice(0, 300)}`);
  }
  const r = spawnSync('docker', ['run', '-d', '--name', container, '--network', 'none', '-e', `MYSQL_ROOT_PASSWORD=${ENGINE_PASSWORD}`, e.image], { encoding: 'utf8' });
  if (r.status !== 0) throw new CannotRun(`${e.label} doesn't start (docker run ${e.image}): ${(r.stderr || '').trim().slice(0, 300)}`);
  started.push(container);
  // The image's first start runs a server without networking to set up root, then the real one: ready is the second.
  const until = Date.now() + READY_SECONDS * 1000;
  for (;;) {
    const q = spawnSync('docker', ['exec', '-e', `MYSQL_PWD=${ENGINE_PASSWORD}`, container, 'mysql', '-uroot', '-N', '-B', '-e', 'SELECT @@skip_networking'], { encoding: 'utf8' });
    if (q.status === 0 && q.stdout.trim() === '0') break;
    if (Date.now() > until) {
      const logs = spawnSync('docker', ['logs', '--tail', '30', container], { encoding: 'utf8' });
      console.log(`${logs.stdout ?? ''}${logs.stderr ?? ''}`.trimEnd());
      throw new CannotRun(`${e.label} (${container}) wasn't ready after ${READY_SECONDS} s: the last 30 lines of its log are above`);
    }
    await sleep(1000);
  }
  const root = { container, client: 'mysql', user: 'root', password: ENGINE_PASSWORD, database: '' };
  return { ...e, root, version: query(root, 'SELECT VERSION()')[0][0], local: false };
}

/** The rows the builders give seed.sql: the catalogue, and the news when its group is written. */
async function builderRows(news) {
  try {
    const { catalogueRows, readImages } = await import('./lib/seed-rows.mjs');
    const entries = [...catalogueRows({ images: readImages(ROOT), root: ROOT }).entries];
    let missing = [];
    if (news) {
      const { newsRows } = await import('./lib/seed-news-rows.mjs');
      const r = newsRows({ translations: true, root: ROOT });
      entries.push(...r.entries);
      missing = r.missing;
    }
    return { entries, missing };
  } catch (e) {
    return { error: e.message };
  }
}

/** The checks of stages 3 to 9 on one engine. */
function engineStages(engine, ctx) {
  const L = engine.label;
  const { project, base, news, omit, rows } = ctx;
  const statementsOf = (m) => ctx.statements.get(m.name);
  const stage = (what, fn) => {
    try {
      return fn();
    } catch (e) {
      if (e instanceof CannotRun) throw e;
      fail(`${L}: ${what}: ${e.message}`);
      return null;
    }
  };

  // 3. Set up and Apply, which must end the same.
  const S = stage('Set up', () => {
    const t = scratch(engine, 'setup');
    const setup = setupStatements(project);
    load(t, setup.statements, 'Set up');
    return snapshot(t, 'Set up', { omitNews: omit });
  });
  const applied = stage(`Apply on the ${BASE} schema`, () => {
    const t = scratch(engine, 'apply');
    load(t, base.schema, `the ${BASE} schema`);
    const names = apply(t, project, 'Apply');
    return { t, names, snap: snapshot(t, 'Apply', { omitNews: omit }) };
  });
  const A = applied?.snap ?? null;
  if (S && A) {
    differences(
      `${L}: Set up (schema.sql, seed.sql, ${plural(project.migrations.length, 'record')}) and Apply on the ${BASE} schema (${span(applied.names)}) end with the same tables and rows`,
      `${L}: Set up and Apply on the ${BASE} schema end differently`,
      compare(S, A, { ignoreRevisionValues: true }),
      `${engine.key}-setup-apply`,
    );
    const problems = [];
    const want = (snap, name, value) => {
      const v = setting(snap, name);
      if (v !== value) problems.push(`${L}: ${name} is ${v === undefined ? 'missing' : `'${v}'`} after ${snap.label}, not '${value}'`);
    };
    want(S, 'catalog_revision', '1');
    want(A, 'catalog_revision', '2');
    if (news) {
      want(S, 'news_revision', '1');
      want(A, 'news_revision', '2');
    }
    report(`${L}: revisions: ${news ? 'catalog_revision and news_revision' : 'catalog_revision'} 1 after Set up, 2 after Apply (${news ? '003 and 012 add' : '003 adds'} one)`, problems);
  }
  if (!S) note(`${L}: the checks that compare with Set up (${BASE} seed, staging) need it: not run`);
  if (!A) note(`${L}: the checks that compare with Apply (run again, cut short, clashes) need it: not run`);
  if (S) {
    if (rows.error) fail(`${L}: Set up's rows can't be counted against the row builders: ${rows.error}`);
    else {
      const counts = new Map();
      for (const e of rows.entries) counts.set(e.table, (counts.get(e.table) ?? 0) + 1);
      const problems = [];
      for (const [t, x] of S.tables) {
        if (t === MIGRATIONS_TABLE) continue;
        const want = counts.get(t) ?? 0;
        if (x.rows.length !== want) problems.push(`${L}: ${t} has ${x.rows.length} rows after Set up; the row builders give ${want}`);
      }
      for (const t of counts.keys()) if (!S.tables.has(t)) problems.push(`${L}: Set up made no table ${t}, which the row builders fill`);
      if (rows.missing.length) problems.push(`${L}: content/news lacks ${plural(rows.missing.length, 'translation file')} (first ${rows.missing[0]}), which the news migrations hold`);
      report(`${L}: Set up holds the builders' rows: ${[...counts].map(([t, n]) => `${t} ${n}`).join(', ')}`, problems);
    }
    if (news && !rows.error) seedBytes(engine, S, rows.entries);
  }

  // 4. Every file again, unrecorded, on Apply's database: no error, and only the revisions move.
  if (A) {
    stage('every file run again', () => {
      for (const m of project.migrations) load(applied.t, statementsOf(m), `${m.name} run again`);
      differences(
        `${L}: every file runs again on Apply's database without an error, changing nothing but the revisions (one more each)`,
        `${L}: running every file again changed more than the revisions`,
        compare(A, snapshot(applied.t, 'run again', { omitNews: omit }), { bumped: true }),
        `${engine.key}-run-again`,
      );
    });
  }

  // 5. A file cut short (the controller keeps what ran before a failure), then Apply: as a clean Apply.
  if (A) {
    const cuts = [];
    project.migrations.forEach((m, i) => {
      const n = statementsOf(m).length;
      const ks = new Set([Math.ceil(n / 2)]);
      if (MIGRATION_PLAN.find((p) => p.name === m.name)?.bump) ks.add(n - 1);
      for (const k of [...ks].sort((x, y) => x - y)) if (k >= 1) cuts.push({ i, m, k, n });
    });
    const done = [];
    for (const c of cuts) {
      const ok = stage(`${c.m.name} cut after ${c.k} of ${c.n} statements`, () => {
        const t = scratch(engine, `cut_${c.m.name.slice(0, 3)}_${c.k}`);
        load(t, base.schema, `the ${BASE} schema`);
        apply(t, { ...project, migrations: project.migrations.slice(0, c.i) }, `Apply up to ${c.m.name}`);
        load(t, statementsOf(c.m).slice(0, c.k), `the first ${c.k} statements of ${c.m.name}`);
        apply(t, project, 'the next Apply');
        const lines = compare(A, snapshot(t, 'Apply after the cut', { omitNews: omit }));
        dropScratch(t);
        if (lines.length) failDifferences(`${L}: ${c.m.name} cut after ${c.k} of ${c.n} statements, then Apply, doesn't end as a clean Apply`, lines, `${engine.key}-cut-${c.m.name.slice(0, 3)}-${c.k}`);
        return !lines.length;
      });
      if (ok) done.push(`${c.m.name.slice(0, 3)} at ${c.k}/${c.n}`);
    }
    if (done.length) pass(`${L}: a file cut short, then Apply, ends as a clean Apply, revisions and AUTO_INCREMENT included: ${done.join(', ')}`);
  }

  // 6. A database set up at v1.0.0 (its seed.sql numbers pictures and documents by AUTO_INCREMENT), then Apply.
  if (S) {
    stage(`${BASE} schema and seed, then Apply`, () => {
      const t = scratch(engine, 'base_seed');
      load(t, [...base.schema, ...base.seed], `the ${BASE} schema and seed`);
      apply(t, project, 'Apply');
      differences(
        `${L}: a database set up at ${BASE} (schema and seed.sql), then Apply, ends as Set up, AUTO_INCREMENT included`,
        `${L}: a database set up at ${BASE}, then Apply, doesn't end as Set up`,
        compare(snapshot(t, `${BASE} + Apply`, { omitNews: omit }), S, { ignoreRevisionValues: true }),
        `${engine.key}-base-seed`,
      );
    });
  }

  // 7. Staging today: admin rows and settings on the v1.0.0 schema, then Apply.
  if (S) stage('staging with admin rows', () => stagingStage(engine, ctx, S));

  // 8 and 9. A row made in the staging admin that clashes with the seed: Apply stops; without it, Apply finishes.
  if (A) for (const clash of CLASHES) stage(clash.what, () => clashStage(engine, ctx, A, clash));
}

/** Stage 3.6: the news texts after Set up, byte for byte as the row builders made them (charset loss, emoji). */
function seedBytes(engine, S, entries) {
  const CHECKED = { news_posts: ['title', 'excerpt', 'description', 'cover_alt', 'body_md'], news_attachments: ['label', 'label_i18n'], news_translations: null };
  const TEXT_TYPES = new Set(['char', 'varchar', 'tinytext', 'text', 'mediumtext', 'longtext']);
  const lines = [];
  let values = 0;
  let astral = 0;
  for (const [table, fixed] of Object.entries(CHECKED)) {
    const x = S.tables.get(table);
    if (!x) {
      lines.push(`${table}: no such table after Set up`);
      continue;
    }
    const keyOf = (value) => x.pk.map((c) => value(c)).join(',');
    const byKey = new Map(x.rows.map((r) => [keyOf((c) => r[x.cols.indexOf(c)]), r]));
    for (const e of entries.filter((en) => en.table === table)) {
      const named = `${table} (${x.pk.map((c) => `${c}=${e.row[c]}`).join(', ')})`;
      const r = byKey.get(keyOf((c) => hexOf(e.row[c])));
      if (!r) {
        lines.push(`${named}: not there after Set up`);
        continue;
      }
      // news_translations: every text column of the row (TEXT and CHAR types, as information_schema names them).
      for (const c of fixed ?? Object.keys(e.row).filter((k) => TEXT_TYPES.has(x.types[x.cols.indexOf(k)]))) {
        const v = e.row[c] ?? null;
        values++;
        if (typeof v === 'string') astral += [...v].filter((ch) => ch.codePointAt(0) > 0xffff).length;
        const have = r[x.cols.indexOf(c)];
        if (have !== hexOf(v)) lines.push(`${named}: ${c} isn't the builder's text (${excerpts(decoded(have), v)})`);
      }
    }
  }
  differences(
    `${engine.label}: Set up keeps the news texts byte for byte (${values} values, ${astral} characters above U+FFFF)`,
    `${engine.label}: Set up doesn't keep the news texts the row builders give`,
    lines,
    `${engine.key}-seed-bytes`,
  );
}

function stagingStage(engine, ctx, S) {
  const L = engine.label;
  const { project, base, news, omit } = ctx;
  const t = scratch(engine, 'staging');
  load(t, base.schema, `the ${BASE} schema`);
  load(t, STAGING_ROWS, 'the staging rows');
  const before = snapshot(t, 'staging before Apply', { omitNews: omit });
  apply(t, project, 'Apply');
  const after = snapshot(t, 'staging after Apply', { omitNews: omit });

  const want = { catalog_revision: '4', ...(news ? { news_revision: '2' } : {}), translator: '', schema_version: '1', deepl_key: 'test-key:fx', enquiry_retention_months: '12' };
  for (const name of ['ip_secret', 'enquiry_purged_on']) want[name] = setting(before, name);
  const problems = [];
  for (const [name, value] of Object.entries(want)) {
    const v = setting(after, name);
    if (v !== value) problems.push(`${L}: staging: ${name} is ${v === undefined ? 'missing' : `'${v}'`} after Apply, not '${value}'`);
  }
  const s = after.tables.get('settings');
  for (const r of s?.rows ?? []) {
    const name = decoded(r[s.cols.indexOf('name')]);
    if (!(name in want)) problems.push(`${L}: staging: Apply added the setting ${name}`);
  }
  report(`${L}: staging (catalog_revision 3, deepl_key, ip_secret): Apply makes catalog_revision 4${news ? ', news_revision 2' : ''}, adds translator and schema_version, keeps the rest`, problems);

  differences(
    `${L}: staging: ${STAGING_ADMIN.join(', ')} are as they were before Apply`,
    `${L}: staging: Apply changed admin rows`,
    compare(only(before, STAGING_ADMIN), only(after, STAGING_ADMIN)),
    `${engine.key}-staging-admin`,
  );
  const content = [...new Set(MIGRATION_PLAN.filter((p) => p.group === 'catalogue' || news).flatMap((p) => p.tables))].filter((x) => x !== 'settings');
  differences(
    `${L}: staging: the catalogue${news ? ' and news' : ''} tables end as after Set up`,
    `${L}: staging: the catalogue${news ? ' and news' : ''} tables don't end as after Set up`,
    compare(only(after, content), only(S, content)),
    `${engine.key}-staging-content`,
  );
  const m = after.tables.get(MIGRATIONS_TABLE);
  const records = (m?.rows ?? []).map((r) => `${decoded(r[m.cols.indexOf('name')])} ${decoded(r[m.cols.indexOf('sha1')])}`);
  const expected = project.migrations.map((x) => `${x.name} ${x.sha1}`);
  report(
    `${L}: staging: ${MIGRATIONS_TABLE} records every file with its sha1`,
    isDeepStrictEqual(records, expected) ? [] : [`${L}: staging: ${MIGRATIONS_TABLE} holds ${records.join(', ') || 'nothing'}, not ${expected.join(', ')}`],
  );
  dropScratch(t);
}

function clashStage(engine, ctx, A, clash) {
  const L = engine.label;
  const { project, base, omit } = ctx;
  const first = project.migrations[0];
  const firstStatements = ctx.statements.get(first.name);
  // The first category row is where the clash stops 001; the settings rows before it stay, as the controller commits them.
  const at = firstStatements.findIndex((s) => /^INSERT INTO categories\b/.test(s)) + 1;
  const settings = firstStatements
    .slice(0, Math.max(at - 1, 0))
    .map((s) => /^INSERT INTO settings\b.* WHERE name = '((?:[^']|'')*)'\)$/s.exec(s)?.[1].replace(/''/g, "'"))
    .filter((n) => n !== undefined);
  const t = scratch(engine, clash.key);
  load(t, base.schema, `the ${BASE} schema`);
  load(t, [clash.row], clash.what);
  const r = applyPending(t, project);
  const problems = [];
  const f = r.failed;
  if (!f) problems.push(`${L}: with ${clash.what}, Apply went through (${r.applied.join(', ')}): the guard skipped a row it should stop at`);
  else {
    if (f.name !== first.name || f.statement !== at || f.of !== firstStatements.length) {
      problems.push(`${L}: with ${clash.what}, Apply stopped at ${f.name} statement ${f.statement} of ${f.of}, not ${first.name} statement ${at} of ${firstStatements.length}`);
    }
    if (!clash.error.test(f.error)) problems.push(`${L}: with ${clash.what}, the error is "${f.error}", not ${clash.error}`);
    if (r.applied.length) problems.push(`${L}: with ${clash.what}, Apply recorded ${r.applied.join(', ')} before it stopped`);
  }
  const names = new Set(query(t, 'SELECT name FROM settings').map(([n]) => n));
  const lacking = settings.filter((n) => !names.has(n));
  if (lacking.length) problems.push(`${L}: after the failed Apply, the settings before the failing statement aren't there: ${lacking.join(', ')}`);
  const recorded = Number(query(t, `SELECT COUNT(*) FROM ${ident(MIGRATIONS_TABLE)}`)[0][0]);
  if (recorded !== 0) problems.push(`${L}: after the failed Apply, ${MIGRATIONS_TABLE} has ${plural(recorded, 'row')}`);
  report(
    `${L}: ${clash.what}: Apply stops at ${first.name} statement ${at} of ${firstStatements.length} (${f ? f.error : 'no error'}), keeps the ${plural(settings.length, 'setting')} before it, records nothing`,
    problems,
  );
  load(t, [clash.fix], clash.fix);
  apply(t, project, `Apply after ${clash.fix}`);
  differences(
    `${L}: ${clash.what}: once it is deleted, Apply finishes and ends as a clean Apply (AUTO_INCREMENT aside)`,
    `${L}: ${clash.what}: once it is deleted, Apply doesn't end as a clean Apply`,
    compare(A, snapshot(t, `Apply after ${clash.fix}`, { omitNews: omit }), { autoIncrement: false }),
    `${engine.key}-${clash.key}`,
  );
  dropScratch(t);
}

/** Stages 3 to 9 on each engine in turn, with the scratch databases and containers removed after each. */
async function databaseStages(groups) {
  if (groups.catalogue.state === 'none') {
    fail('database checks: the catalogue migrations are not written yet, so Apply can\'t make what Set up loads: npm run seed -- --migrations writes them');
    return;
  }
  if (groups.catalogue.state === 'partial') {
    note('database checks skipped: the catalogue group is partly there (see lint)');
    return;
  }
  const local = localEngine();
  removeLeftovers();
  const project = projectDatabase(ROOT);
  const news = groups.news.state === 'complete';
  if (!news) note('news group not generated yet: news tables left out');
  const ctx = {
    project,
    news,
    omit: !news,
    base: { schema: textStatements(baseFile('database/schema.sql')).statements, seed: textStatements(baseFile('database/seed.sql')).statements },
    statements: new Map(project.migrations.map((m) => [m.name, fileStatements(m.file).statements])),
    rows: await builderRows(news),
  };
  rmSync(join(ROOT, REPORTS), { recursive: true, force: true });
  const engines = [local];
  if (opts.engines === 'all') engines.push(...ENGINES);
  for (const e of engines) {
    const engine = e.root ? e : await otherEngine(e);
    note(`${engine.label}: ${engine.version}${engine.local ? ' (erglon-db)' : ` (${engine.root.container})`}`);
    try {
      engineStages(engine, ctx);
    } finally {
      cleanup();
    }
  }
}

// ---------- run ----------

const baseCache = new Map();
/** A file of database/ as v1.0.0, the first release, had it: a copy is kept in tests/fixtures/db-v1.0.0/. */
function baseFile(path) {
  if (!baseCache.has(path)) {
    const copy = join(ROOT, BASE_DIR, path.replace(/^database\//, ''));
    if (!existsSync(copy)) throw new CannotRun(`${BASE_DIR} has no ${path.replace(/^database\//, '')}: the checks start from v1.0.0's database/`);
    baseCache.set(path, readFileSync(copy, 'utf8'));
  }
  return baseCache.get(path);
}

async function main() {
  const schemaText = readFileSync(join(ROOT, SCHEMA), 'utf8');
  const seedPath = join(ROOT, 'database/seed.sql');
  const migrations = readMigrations();
  const groups = groupStates(migrations.files);

  // 0. port
  if (controllerReadable()) {
    let inputs = [];
    try {
      const cases = JSON.parse(readFileSync(join(ROOT, CASES), 'utf8'));
      inputs = cases.map((c) => ({ kind: 'case', label: `${CASES} "${c.name}"`, text: c.sql }));
    } catch (e) {
      fail(`port: ${CASES} can't be read (${e.message}): its cases are the port check's first inputs`);
    }
    inputs.push({ kind: 'file', label: SCHEMA, text: schemaText });
    if (existsSync(seedPath)) inputs.push({ kind: 'file', label: 'database/seed.sql', text: readFileSync(seedPath, 'utf8') });
    inputs.push({ kind: 'file', label: `${BASE} schema.sql`, text: baseFile('database/schema.sql') }, { kind: 'file', label: `${BASE} seed.sql`, text: baseFile('database/seed.sql') });
    for (const f of migrations.files) inputs.push({ kind: 'migration', label: `${MIGRATIONS}/${f.name}`, text: f.text ?? f.buf.toString('utf8') });
    await portStage(inputs);
  } else note("port check skipped: the controller's code isn't on this computer");

  // 1. lint, 2. lock
  lintStage(migrations, schemaText, groups);
  const unlisted = lockStage(migrations.files);
  if (opts.release) await releaseStage(groups);

  // 3-9. databases
  if (!opts.quick) await databaseStages(groups);

  if (opts.lockNew) {
    if (!unlisted.length) note('--lock-new: every file is frozen already');
    else if (tally.failed) note('--lock-new: nothing frozen, as a check failed');
    else {
      try {
        appendLock(ROOT, unlisted.map((f) => ({ name: f.name, sha1: f.sha1 })));
        pass(`lock: froze ${unlisted.map((f) => f.name).join(', ')} in ${LOCK_FILE}`);
      } catch (e) {
        fail(`lock: ${e.message}`);
      }
    }
  }
  console.log(`check:migrations: ${tally.passed} passed, ${tally.failed} failed`);
}

let code = 0;
try {
  await main();
  code = tally.failed ? 1 : 0;
} catch (e) {
  if (e instanceof CannotRun) console.error(`check:migrations: ${e.message}`);
  else console.error(`check:migrations: it stopped: ${e.stack ?? e.message}`);
  code = 2;
} finally {
  cleanup();
}
process.exit(code);
