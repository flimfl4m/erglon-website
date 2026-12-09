// The local database, run by the controller's rules (scripts/lib/sitedb.mjs) so that it ends up as staging and live
// do. erglon-db is MariaDB 10.6 from docker-compose.yml. Its first start loads schema.sql and seed.sql (initdb), which
// can't record migrations, so syncLocal() does: it sets up an empty database, records every migration on a fresh
// volume, and applies the pending migrations anywhere else. SQL goes through the server's own command-line client
// (docker exec, one session per call), so the same functions also work on check:migrations' throwaway containers.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CREATE_MIGRATIONS_TABLE,
  MIGRATIONS_TABLE,
  describeState,
  fileStatements,
  ident,
  migrationState,
  projectDatabase,
  recordMigration,
  schemaColumns,
  schemaTables,
  setupStatements,
} from './sitedb.mjs';

const ROOT = join(import.meta.dirname, '..', '..');

/** The site's database in erglon-db, with the login the site's PHP uses. */
export const PROJECT_DB = Object.freeze({ container: 'erglon-db', client: 'mariadb', user: 'erglon', password: 'erglon-local-dev', database: 'erglon' });
/** The same server as root, with no database chosen (for scratch databases). */
export const ROOT_DB = Object.freeze({ container: 'erglon-db', client: 'mariadb', user: 'root', password: 'erglon-local-root', database: '' });

const ERROR_LINE = /^ERROR (\d+) \(([0-9A-Z]{5})\)(?: at line \d+)?: (.*)$/m;
const ESCAPES = { 0: '\0', t: '\t', n: '\n', '\\': '\\' };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const oneLine = (sql) => sql.replace(/\s+/g, ' ').trim().slice(0, 160);

/** Feeds SQL to the target's client. The password goes in the client's environment, not on its command line. */
function client(target, input) {
  const args = ['exec', '-i', '-e', `MYSQL_PWD=${target.password}`, target.container, target.client, `-u${target.user}`];
  args.push('--default-character-set=utf8mb4', '--batch', '--skip-column-names', ...(target.database ? [target.database] : []));
  const r = spawnSync('docker', args, { input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 120000 });
  // A client that stops at an error stops reading as well, so the rest of the input can't be written: expected.
  if (r.error && r.error.code !== 'EPIPE') throw new Error(`${target.client} in ${target.container}: ${r.error.message}`);
  return r;
}

const failure = (target, r) =>
  new Error(`${target.client} in ${target.container} failed (exit ${r.status ?? r.signal}): ${(r.stderr || r.stdout).trim().slice(0, 600) || 'no message'}`);

/**
 * Runs statements in order in one session, with autocommit, and stops at the first that fails: the controller's
 * DbClient.exec. It returns how many ran, and the error with its number. A marker row comes before each statement,
 * so the output shows how far the client got. Our SQL has no backslash outside quoted literals, so the client never
 * takes any of it for one of its own commands. Throws when the client can't run at all (container down, login refused).
 */
export function exec(target, statements) {
  // The delimiter goes on a line of its own, in case a statement ends in a -- comment.
  const input = statements.map((s, i) => `SELECT 'rb:${i}';\n${s}\n;\n`).join('') + "SELECT 'rb:end';\n";
  const r = client(target, input);
  const last = r.stdout
    .split('\n')
    .filter((l) => /^rb:(\d+|end)$/.test(l))
    .at(-1);
  if (r.status === 0 && last === 'rb:end') return { done: statements.length, error: null, code: null };
  const m = ERROR_LINE.exec(r.stderr);
  // rb:k is the last marker printed, so statement k failed and the k before it ran. Without any marker the client
  // failed before the first statement (a login or a database name), which is no statement's error.
  if (r.status !== 0 && m && last && last !== 'rb:end') return { done: Number(last.slice(3)), error: m[3], code: Number(m[1]) };
  throw failure(target, r);
}

/** The rows of one query, as lists of column values (NULL is null). Throws on an SQL error, with errno and sqlState. */
export function query(target, sql) {
  const r = client(target, `${sql.replace(/;\s*$/, '')}\n;\n`);
  if (r.status !== 0) {
    const m = ERROR_LINE.exec(r.stderr);
    if (m) throw Object.assign(new Error(`${m[3]} (${oneLine(sql)})`), { errno: Number(m[1]), sqlState: m[2] });
    throw failure(target, r);
  }
  if (!r.stdout) return [];
  // --batch puts a tab between columns and escapes NUL, tab, newline and backslash in values. One empty column prints
  // as an empty line, so only the final newline is dropped.
  return r.stdout
    .replace(/\n$/, '')
    .split('\n')
    .map((line) => line.split('\t').map((v) => (v === 'NULL' ? null : v.replace(/\\([0tn\\])/g, (_, c) => ESCAPES[c]))));
}

/** The names of the database's tables and views, sorted as the controller lists them (tables first, then by name). */
export function listTables(target) {
  return query(target, 'SHOW FULL TABLES')
    .map(([name, type]) => ({ name, view: /VIEW/i.test(type ?? '') }))
    .sort((a, b) => Number(a.view) - Number(b.view) || a.name.localeCompare(b.name))
    .map((t) => t.name);
}

const recordsOf = (target) =>
  query(target, `SELECT \`name\`, \`sha1\`, \`applied_at\` FROM ${ident(MIGRATIONS_TABLE)} ORDER BY \`name\``).map(([name, sha1, at]) => ({ name, sha1, applied_at: at }));

/** The migrations recorded in _rebuildly_migrations, by name; [] when the database has no such table (untracked). */
export function appliedMigrations(target) {
  return listTables(target).includes(MIGRATIONS_TABLE) ? recordsOf(target) : [];
}

/** Where the database stands against the project's migrations: pending, changed, missing (sitedb.migrationState). */
export function stateOf(target, project) {
  const tables = listTables(target);
  return migrationState(tables, tables.includes(MIGRATIONS_TABLE) ? recordsOf(target) : [], project);
}

/**
 * Set up an empty database as the controller's Set up database does: schema.sql, seed.sql, then every migration
 * recorded as applied, in one session and no transaction. Like the controller, it refuses a database with tables.
 */
export function setUp(target, project) {
  const own = listTables(target).filter((t) => t !== MIGRATIONS_TABLE);
  if (own.length) throw new Error(`The database already has ${plural(own.length, 'table')}: Set up is for an empty database. Apply migrations brings an existing one up to date.`);
  const { statements, parts } = setupStatements(project);
  const r = exec(target, statements);
  return { done: r.done, error: r.error, of: statements.length, parts };
}

/**
 * Applies the pending migrations in order, each recorded as it succeeds, and stops at the first failure: the
 * controller's applyMigrations, with its ApplyResult. There is no transaction, because the controller's clients
 * commit what ran before an error anyway: the statements before a failing one stay, as they do on the server.
 */
export function applyPending(target, project, { log = () => {} } = {}) {
  const applied = [];
  const made = exec(target, [CREATE_MIGRATIONS_TABLE]);
  if (made.error) throw new Error(`Couldn't create ${MIGRATIONS_TABLE}: ${made.error}`);
  for (const m of stateOf(target, project).pending) {
    const { statements, notes } = fileStatements(m.file);
    for (const n of notes) log(`  • ${n}`);
    const r = exec(target, [...statements, recordMigration(m)]);
    if (r.error) {
      const inMigration = r.done < statements.length;
      return {
        applied,
        failed: {
          name: m.name,
          statement: inMigration ? r.done + 1 : statements.length + 1,
          of: statements.length,
          error: r.error,
          sql: inMigration ? statements[r.done].replace(/\s+/g, ' ').slice(0, 160) : `recording it in ${MIGRATIONS_TABLE}`,
          rolledBack: false,
        },
      };
    }
    applied.push(m.name);
    log(`  ✓ ${m.name} (${plural(statements.length, 'statement')})`);
  }
  return { applied, failed: null };
}

/**
 * Whether initdb made this database: no migrations table, and exactly schema.sql's tables, all of them base tables
 * with schema.sql's columns in schema.sql's order.
 */
function freshVolume(target, project, st) {
  const want = schemaColumns(readFileSync(project.schema, 'utf8'));
  if (st.tracked || st.tables.length !== want.size || !st.tables.every((t) => want.has(t))) return false;
  const have = new Map();
  const rows = query(
    target,
    'SELECT c.TABLE_NAME, c.COLUMN_NAME FROM information_schema.COLUMNS c JOIN information_schema.TABLES t ' +
      "ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME WHERE c.TABLE_SCHEMA = DATABASE() AND t.TABLE_TYPE = 'BASE TABLE' " +
      'ORDER BY c.TABLE_NAME, c.ORDINAL_POSITION',
  );
  for (const [table, column] of rows) have.set(table, [...(have.get(table) ?? []), column]);
  return have.size === want.size && [...want].every(([table, columns]) => have.get(table)?.join('\n') === columns.join('\n'));
}

/**
 * The warning for tables schema.sql creates that the database lacks, or null. Migrations don't create them yet, so
 * only a reset brings them.
 */
export function missingTablesWarning(target, project) {
  if (!project.schema) return null;
  const have = new Set(listTables(target));
  const missing = schemaTables(readFileSync(project.schema, 'utf8')).filter((t) => !have.has(t));
  if (!missing.length) return null;
  return `⚠ The local database has no ${missing.join(', ')} (schema.sql has them and no migration creates them yet): npm run db:reset rebuilds it from schema.sql and seed.sql.`;
}

/**
 * Brings the local database in step with database/ by the controller's rules:
 *  - empty (no tables, untracked): Set up, as Deploy offers on an empty staging database;
 *  - a fresh volume (untracked, and exactly schema.sql's tables and columns): initdb has run schema.sql and seed.sql,
 *    which is Set up without the records, so every migration is recorded as already applied;
 *  - anything else with pending migrations: they are applied in order, as Deploy does on staging.
 * It logs what it did, and the warnings (changed or missing migrations, tables schema.sql has that the database
 * lacks). Nothing is logged when the database was already in step. Throws when a step fails.
 */
export function syncLocal({ log = console.log, target = PROJECT_DB, root = ROOT } = {}) {
  const project = projectDatabase(root);
  if (!project) return { action: 'none', applied: [], warnings: [] };
  const st = stateOf(target, project);
  const warnings = describeState(st, 'local').filter((l) => l.startsWith('⚠'));
  let action = 'current';
  let applied = [];
  if (!st.tables.length && !st.tracked && project.schema) {
    const r = setUp(target, project);
    if (r.error) throw new Error(`Setting up the local database failed at statement ${r.done + 1} of ${r.of}: ${r.error}. Run npm run db:reset.`);
    log(`database: set up from ${r.parts.join(', ')}`);
    action = 'setup';
  } else if (project.schema && freshVolume(target, project, st)) {
    const r = exec(target, [CREATE_MIGRATIONS_TABLE, ...project.migrations.map(recordMigration)]);
    if (r.error) throw new Error(`Recording the migrations in the local database failed: ${r.error}. Run npm run db:reset.`);
    log(`database: recorded ${project.migrations.length} migration(s) as already applied (fresh volume: schema.sql and seed.sql loaded)`);
    action = 'recorded';
  } else if (st.pending.length) {
    const r = applyPending(target, project, { log });
    applied = r.applied;
    if (r.failed) {
      const f = r.failed;
      throw new Error(
        `${f.name}: statement ${f.statement} of ${f.of} failed: ${f.error} (${f.sql}). The statements before it stayed, as they do on the server. ` +
          'Remove what clashes and run npm run db:migrate, or start again from the seed with npm run db:reset.',
      );
    }
    log(`database: applied ${applied.join(', ')}`);
    action = 'applied';
  }
  const missing = missingTablesWarning(target, project);
  if (missing) warnings.push(missing);
  for (const w of warnings) log(w);
  return { action, applied, warnings };
}
