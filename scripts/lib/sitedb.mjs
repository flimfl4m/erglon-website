// The Rebuildly controller's database rules, ported so local tooling runs database/ the way the controller does on
// staging and live (Set up database, Apply migrations, Deploy). The originals are the controller's
// packages/server/src/deploy/sitedb/ (sql.ts, migrations.ts, client.ts, helper.ts).
// PORTED_FROM pins the sha1 of each file as ported. npm run check:migrations fails when one changes, and it compares
// this splitter with the controller's own on tests/fixtures/sql-cases.json and on every SQL file of the project.
// Ported line for line. The differences: migrationState takes the table list and the migration records as values
// instead of asking a database client, runList and phpBatches return what the controller would send instead of
// sending it, and schemaTables / schemaColumns are local helpers.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

export const PORTED_FROM = Object.freeze({
  'sql.ts': '12d3221c2469bd3ca0f7c14621034a4bcf06473e',
  'migrations.ts': '4e0d8b99e9dcc0562bc3344760adef17f2592987',
  'client.ts': '7ad4be847915c3efe239a1464dd2d09ce43e9154',
  'helper.ts': 'd75320ae4e79993246826bd424287f20042eb8cf',
});

// packages/shared/src/deploy.ts:580
export const MIGRATIONS_TABLE = '_rebuildly_migrations';

// ---------- sql.ts ----------

/**
 * Splits SQL text into statements: quotes, comments and mysql's DELIMITER lines respected (sql.ts:7-65).
 * As in the controller, cur.trim() runs for every character outside quotes, so the time grows with the square of a
 * statement's length outside its quoted literals: 262,144 characters take about 15 s. Real statements are long only
 * inside literals, which are added in one step. Build big test statements the same way.
 */
export function splitSql(text) {
  const out = [];
  let delim = ';';
  let cur = '';
  let i = 0;
  const n = text.length;
  const push = () => {
    const t = cur.trim();
    if (t && !onlyComments(t)) out.push(t);
    cur = '';
  };
  while (i < n) {
    // DELIMITER $$ (for triggers and procedures) is a client command, on a line of its own between statements.
    if (!cur.trim() && (i === 0 || text[i - 1] === '\n')) {
      const m = /^[ \t]*DELIMITER[ \t]+(\S+)[ \t]*(?:\r?\n|$)/i.exec(text.slice(i, i + 200));
      if (m) {
        delim = m[1];
        i += m[0].length;
        cur = '';
        continue;
      }
    }
    const c = text[i];
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < n) {
        if (text[j] === '\\' && c !== '`') j += 2;
        else if (text[j] === c && text[j + 1] === c) j += 2;
        else if (text[j] === c) break;
        else j++;
      }
      cur += text.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if ((c === '-' && text[i + 1] === '-' && (i + 2 >= n || /\s/.test(text[i + 2]))) || c === '#') {
      const j = text.indexOf('\n', i);
      i = j < 0 ? n : j;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      const j = text.indexOf('*/', i + 2);
      const end = j < 0 ? n : j + 2;
      cur += text.slice(i, end);
      i = end;
      continue;
    }
    if (text.startsWith(delim, i)) {
      push();
      i += delim.length;
      continue;
    }
    cur += c;
    i++;
  }
  push();
  return out;
}

/** Nothing but /* comments *\/ (not the /*! kind, which MySQL runs) (sql.ts:68). */
const onlyComments = (s) => !s.replace(/\/\*(?!!)[\s\S]*?\*\//g, '').trim();

/** A string as a MySQL literal (the same escapes as mysql_real_escape_string) (sql.ts:70-77). */
export function sqlString(s) {
  return (
    "'" +
    // eslint-disable-next-line no-control-regex
    s.replace(/[\0\n\r\b\t\\'"\x1a]/g, (ch) => ({ '\0': '\\0', '\n': '\\n', '\r': '\\r', '\b': '\\b', '\t': '\\t', '\\': '\\\\', "'": "\\'", '"': '\\"', '\x1a': '\\Z' })[ch]) +
    "'"
  );
}

/** `name`, with any backtick in it doubled (sql.ts:90). */
export const ident = (name) => '`' + name.replace(/`/g, '``') + '`';

// sql.ts:92-97
const NAME = '(`(?:[^`]|``)+`|[\\w$]+)(?:\\s*\\.\\s*(`(?:[^`]|``)+`|[\\w$]+))?';
const unquote = (s) => (s.startsWith('`') ? s.slice(1, -1).replace(/``/g, '`') : s);
/** The table in "db.table" or "table". */
const tableOf = (m, at = 1) => unquote(m[at + 1] ?? m[at]);
/** A statement without the comments in front of it. (migrations.ts has its own, migrationLead below.) */
const lead = (s) => s.replace(/^(\s*\/\*(?!!)[\s\S]*?\*\/)+\s*/, '').trimStart();

/**
 * Readies an export for a shared host's database, which is the one database the push points at (sql.ts:141-174):
 *  - CREATE DATABASE and USE lines are left out;
 *  - LOCK TABLES / UNLOCK TABLES are left out;
 *  - DEFINER=… is taken off views, triggers and routines.
 */
export function prepareStatements(statements) {
  const kept = [];
  let skippedDb = 0;
  let skippedLocks = 0;
  let definers = 0;
  for (const raw of statements) {
    const s = lead(raw);
    if (/^(CREATE\s+(DATABASE|SCHEMA)\b|USE\s)/i.test(s)) {
      skippedDb++;
      continue;
    }
    if (/^(LOCK|UNLOCK)\s+TABLES\b/i.test(s)) {
      skippedLocks++;
      continue;
    }
    const noDefiner = raw.replace(/\bDEFINER\s*=\s*(`[^`]*`|'[^']*'|[^\s@]+)@(`[^`]*`|'[^']*'|[^\s*]+)\s*/gi, () => {
      definers++;
      return '';
    });
    kept.push(noDefiner);
  }
  const notes = [];
  if (skippedDb) notes.push(`Left out ${skippedDb} CREATE DATABASE / USE line(s): it imports into the live database you set, whatever the file was exported from.`);
  if (skippedLocks) notes.push(`Left out ${skippedLocks} LOCK / UNLOCK TABLES line(s) (only a speed-up, and shared hosts often refuse them).`);
  if (definers) notes.push(`Took DEFINER=… off ${definers} statement(s) (it names a user from where the file came from; the live login is used instead).`);
  return { statements: kept, notes };
}

/** Session settings (SET …): each request through PHP is a new connection, so they're sent again with every batch (sql.ts:176-177). */
export const isSessionSetting = (s) => /^(\/\*!\d*\s*)?SET\s/i.test(lead(s));

/** The statements of SQL text, readied as the controller readies a file. */
export function textStatements(text) {
  return prepareStatements(splitSql(text));
}

// ---------- migrations.ts ----------

const sha1 = (data) => createHash('sha1').update(data).digest('hex');

/** The project's database/ folder, or null when it has none (or nothing in it) (migrations.ts:31-54). */
export function projectDatabase(projectDir) {
  const dir = join(projectDir, 'database');
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return null;
  const file = (name) => (statSync(join(dir, name), { throwIfNoEntry: false })?.isFile() ? join(dir, name) : null);
  const mdir = join(dir, 'migrations');
  let names = [];
  try {
    names = readdirSync(mdir)
      .filter((n) => /\.sql$/i.test(n) && statSync(join(mdir, n)).isFile())
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  } catch {
    /* no migrations yet */
  }
  const migrations = names.map((name) => {
    const f = join(mdir, name);
    return { name, file: f, sha1: sha1(readFileSync(f)) };
  });
  const schema = file('schema.sql');
  const seed = file('seed.sql');
  if (!schema && !seed && !migrations.length) return null;
  return { dir, schema, seed, migrations };
}

/** The statements of one SQL file, readied for a shared host (no CREATE DATABASE / USE, no DEFINER) (migrations.ts:63-66). */
export function fileStatements(file) {
  return prepareStatements(splitSql(readFileSync(file, 'utf8')));
}

// migrations.ts:68-74
export const CREATE_MIGRATIONS_TABLE =
  `CREATE TABLE IF NOT EXISTS ${ident(MIGRATIONS_TABLE)} (` +
  '`name` VARCHAR(191) NOT NULL PRIMARY KEY, `sha1` CHAR(40) NOT NULL, `applied_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP' +
  ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4';

export const recordMigration = (m) => `INSERT INTO ${ident(MIGRATIONS_TABLE)} (\`name\`, \`sha1\`) VALUES (${sqlString(m.name)}, ${sqlString(m.sha1)})`;

/**
 * Where a database stands against the project's migrations (migrations.ts:89-108). The controller reads the table
 * list and the records itself; here they are passed in: `allTables` as SHOW FULL TABLES names them, `applied` the rows
 * of _rebuildly_migrations (ignored when that table isn't in `allTables`, as the controller never reads it then).
 */
export function migrationState(allTables, applied, project) {
  const tracked = allTables.includes(MIGRATIONS_TABLE);
  const tables = allTables.filter((t) => t !== MIGRATIONS_TABLE);
  // The controller's ORDER BY `name`. Migration names start with their unique number, so any collation gives this order.
  const rows = tracked
    ? applied
        .map((a) => ({ name: String(a.name), sha1: String(a.sha1), applied_at: a.applied_at == null ? null : String(a.applied_at) }))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    : [];
  const done = new Map(rows.map((a) => [a.name, a.sha1]));
  return {
    tables,
    tracked,
    applied: rows,
    pending: project.migrations.filter((m) => !done.has(m.name)),
    changed: project.migrations.filter((m) => done.has(m.name) && done.get(m.name) !== m.sha1),
    missing: rows.filter((a) => !project.migrations.some((m) => m.name === a.name)).map((a) => a.name),
  };
}

/** Plain data changes only: these can be undone together if one fails. DDL commits on its own in MySQL (migrations.ts:110-113). */
const DML = /^(INSERT|REPLACE|UPDATE|DELETE)\b/i;
/** migrations.ts's own lead: it also skips -- and # comment lines, which sql.ts's lead leaves. */
const migrationLead = (s) => s.replace(/^(\s*(--[^\n]*\n|#[^\n]*\n|\/\*(?!!)[\s\S]*?\*\/))+\s*/, '').trimStart();
export const isDataOnly = (statements) => statements.length > 0 && statements.every((s) => DML.test(migrationLead(s)));

/** Through PHP each request is a new connection, so a transaction only holds within one request's batch (migrations.ts:115-118). */
export const ONE_BATCH = Object.freeze({ statements: 380, bytes: 400 * 1024 });
export const fitsOneBatch = (statements) =>
  statements.length + 2 <= ONE_BATCH.statements && statements.reduce((n, s) => n + Buffer.byteLength(s), 0) < ONE_BATCH.bytes;

/**
 * What applyMigrations sends for one pending file (migrations.ts:144-145): its statements and its record, inside
 * START TRANSACTION … COMMIT when it is data only and runs directly (`direct`, the controller's mysql2 client) or
 * fits one PHP batch. On an error both clients commit what ran before the controller's ROLLBACK, so `tx` decides the
 * message, not what stays.
 */
export function runList(statements, m, { direct = false } = {}) {
  const tx = isDataOnly(statements) && (direct || fitsOneBatch(statements));
  const run = tx ? ['START TRANSACTION', ...statements, recordMigration(m), 'COMMIT'] : [...statements, recordMigration(m)];
  return { tx, run };
}

/** Set up an empty database: schema.sql, then seed.sql, then every migration recorded as applied (the schema already has them) (migrations.ts:169-184). */
export function setupStatements(project) {
  const statements = [];
  const notes = [];
  const parts = [];
  for (const f of [project.schema, project.seed]) {
    if (!f) continue;
    const r = fileStatements(f);
    statements.push(...r.statements);
    notes.push(...r.notes);
    parts.push(`${basename(f)} (${r.statements.length})`);
  }
  statements.push(CREATE_MIGRATIONS_TABLE, ...project.migrations.map(recordMigration));
  if (project.migrations.length) parts.push(`${project.migrations.length} migration(s) recorded as already applied`);
  return { statements, notes, parts };
}

/** One line for a database's migrations, for Deploy and the panels: "2 migrations pending: 003_x.sql, 004_y.sql" (migrations.ts:186-196). */
export function describeState(s, where) {
  const out = [];
  if (!s.tables.length && !s.tracked) out.push(`The ${where} database is empty: Set up database creates it from database/schema.sql.`);
  else if (s.pending.length)
    out.push(`${s.pending.length} migration${s.pending.length === 1 ? '' : 's'} pending on ${where}: ${s.pending.map((m) => m.name).join(', ')}`);
  else out.push(`The ${where} database is up to date with database/migrations (${s.applied.length} applied).`);
  for (const m of s.changed) out.push(`⚠ ${m.name} changed after it was applied on ${where}: it won't be run again. Put the change in a new migration.`);
  if (s.missing.length) out.push(`⚠ Applied on ${where} but no longer in the project: ${s.missing.join(', ')}`);
  return out;
}

// ---------- client.ts ----------

/** Each request through PHP carries at most this much SQL (client.ts:103-105). */
const BATCH_BYTES = 512 * 1024;
const BATCH_STATEMENTS = 400;

/**
 * How the controller's PHP route cuts statements into requests (client.ts:187-197): at most 400 statements and
 * 512 × 1024 characters (String length, not bytes) each; a longer statement goes alone. Each request is a new
 * connection, so a transaction never spans two of them.
 */
export function phpBatches(statements) {
  const batches = [];
  let done = 0;
  while (done < statements.length) {
    const batch = [];
    let bytes = 0;
    while (done + batch.length < statements.length && batch.length < BATCH_STATEMENTS) {
      const s = statements[done + batch.length];
      if (batch.length && bytes + s.length > BATCH_BYTES) break;
      batch.push(s);
      bytes += s.length;
    }
    batches.push(batch);
    done += batch.length;
  }
  return batches;
}

// ---------- local helpers (not in the controller) ----------

const CREATE_TABLE = new RegExp('^CREATE\\s+(?:OR\\s+REPLACE\\s+)?TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?' + NAME, 'i');
/** Definitions in a CREATE TABLE list that are not columns. All are reserved words, so a bare column can't be called that. */
const NOT_COLUMN = /^(PRIMARY|UNIQUE|KEY|INDEX|CONSTRAINT|FOREIGN|FULLTEXT|SPATIAL|CHECK|LIKE)\b/i;

/** The column names of a CREATE TABLE whose name ends at `from`, in order; [] when no definition list follows (LIKE, AS SELECT). */
function columnsOf(s, from) {
  const open = /^\s*\(/.exec(s.slice(from));
  if (!open) return [];
  const parts = [];
  let depth = 1;
  let cur = '';
  for (let i = from + open[0].length; i < s.length && depth > 0; i++) {
    const c = s[i];
    if (c === "'" || c === '"' || c === '`') {
      // The splitter's quote rules.
      let j = i + 1;
      while (j < s.length) {
        if (s[j] === '\\' && c !== '`') j += 2;
        else if (s[j] === c && s[j + 1] === c) j += 2;
        else if (s[j] === c) break;
        else j++;
      }
      cur += s.slice(i, j + 1);
      i = j;
    } else if (c === '/' && s[i + 1] === '*') {
      const j = s.indexOf('*/', i + 2);
      const end = j < 0 ? s.length : j + 2;
      cur += s.slice(i, end);
      i = end - 1;
    } else if (c === '(' || c === ')') {
      depth += c === '(' ? 1 : -1;
      if (depth > 0) cur += c;
    } else if (c === ',' && depth === 1) {
      parts.push(cur);
      cur = '';
    } else cur += c;
  }
  parts.push(cur);
  const out = [];
  for (const part of parts) {
    const d = lead(part);
    if (NOT_COLUMN.test(d)) continue;
    const m = /^(`(?:[^`]|``)+`|[\w$]+)/.exec(d);
    if (m) out.push(unquote(m[1]));
  }
  return out;
}

/**
 * The column names of every CREATE TABLE in SQL text, by table, in the order the text creates them (a table created
 * twice keeps its first place and its last columns). Statements come from textStatements, so -- and # comments are
 * already gone. Used to tell a database made from schema.sql alone (a fresh local volume) from an older one.
 */
export function schemaColumns(text) {
  const out = new Map();
  for (const raw of textStatements(text).statements) {
    const s = lead(raw);
    const m = CREATE_TABLE.exec(s);
    if (m) out.set(tableOf(m), columnsOf(s, m[0].length));
  }
  return out;
}

/** The tables SQL text creates, in order. */
export function schemaTables(text) {
  return [...schemaColumns(text).keys()];
}
