// database/seed.sql and the generated migrations (database/migrations/001-012) from content/catalog/ and
// content/news/. The rows come from the row builders (lib/seed-rows.mjs,
// lib/seed-news-rows.mjs) and the SQL from lib/seed-sql.mjs: seed.sql has them as plain INSERTs for Set up, the
// migrations as guarded INSERTs for Apply, so both end with the same tables. Seeds no admin user.
//   node scripts/gen-seed.mjs [--images] [--migrations] [--originals] [--check]
//     (none)        check content/catalog with validate-catalog.mjs, then write database/seed.sql
//     --images      rebuild the catalogue pictures first (also done when images.json lacks one)
//     --migrations  also write each migration group whose content is complete and which isn't written yet, and
//                   freeze it in database/migrations.lock. A written group is never written again.
//     --originals   news rows from the originals alone, reading no translation file: seed.sql while the translations
//                   are still being written. Refused once the news migrations exist, as they hold the translations.
//     --check       write nothing; fail when seed.sql isn't what the content gives, or a migration group isn't
//                   written and frozen when it should be (npm run seed:check). It skips validate-catalog.mjs, which
//                   needs the old site's files, and never rebuilds pictures. Give it --originals if seed.sql was so written.
// Exit codes: 0 done, 1 a problem (the message says what), 2 a wrong option.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { newsRows } from './lib/seed-news-rows.mjs';
import { IMAGES_JSON, catalogueImageKeys, catalogueRows, readImages } from './lib/seed-rows.mjs';
import { LOCK_FILE, MIGRATION_PLAN, appendLock, measure, readLock, renderGroup, renderSeed } from './lib/seed-sql.mjs';

const ROOT = join(import.meta.dirname, '..');
const SEED = 'database/seed.sql';
const MIGRATIONS = 'database/migrations';
const GROUPS = ['catalogue', 'news'];

const OPTIONS = ['--images', '--migrations', '--originals', '--check'];
const args = process.argv.slice(2);
const unknown = args.filter((a) => !OPTIONS.includes(a));
if (unknown.length) {
  console.error(`seed: unknown option ${unknown.join(' ')} (node scripts/gen-seed.mjs [--images] [--migrations] [--originals] [--check])`);
  process.exit(2);
}
const CHECK = args.includes('--check');
const IMAGES = args.includes('--images');
const MIGRATE = args.includes('--migrations');
const ORIGINALS = args.includes('--originals');
if (CHECK && (IMAGES || MIGRATE)) {
  console.error('seed:check: --check writes nothing, so it takes neither --images nor --migrations');
  process.exit(2);
}

/** The npm command that writes seed.sql (and the flags given) the way this run reads content/news. */
function seedCommand(...flags) {
  const all = [...flags, ...(ORIGINALS ? ['--originals'] : [])];
  return `npm run seed${all.length ? ` -- ${all.join(' ')}` : ''}`;
}

const kb = (bytes, digits = 0) => (bytes / 1024).toFixed(digits);
const sha1 = (data) => createHash('sha1').update(data).digest('hex');
const controllerOrder = (a, b) => a.localeCompare(b, 'en', { numeric: true });
const number = (name) => Number(/^\d+/.exec(name)?.[0] ?? NaN);

const MIXED = 'the news migrations are written and hold the news translations, so seed.sql must hold them too: leave out --originals';

/** validate-catalog.mjs, as before every seed: it also checks the product pictures in the old site's files. */
function validateCatalogue() {
  try {
    execFileSync(process.execPath, [join(ROOT, 'scripts/validate-catalog.mjs')], { stdio: 'inherit' });
  } catch (e) {
    throw new Error(e.status ? 'content/catalog has the problems listed above: nothing written' : `validate-catalog.mjs didn't run: ${e.message}`);
  }
}

/** images.json, rebuilt from the old site's files (scripts/catalog-images.mjs) when it lacks a picture or --images asks for it. */
async function catalogueImages() {
  const images = readImages(ROOT);
  const lacking = catalogueImageKeys(ROOT).filter((k) => !images[k]);
  if (CHECK) {
    if (lacking.length) throw new Error(`${IMAGES_JSON} has no ${lacking[0]}: run npm run seed -- --images`);
    return images;
  }
  if (!lacking.length && !IMAGES) return images;
  const { buildCatalogImages } = await import('./catalog-images.mjs');
  const rebuilt = await buildCatalogImages({ quiet: true });
  console.log(`• catalogue pictures rebuilt: public/assets/catalog/ and ${IMAGES_JSON}`);
  return rebuilt;
}

/**
 * Where each group of MIGRATION_PLAN stands: 'frozen' when every file is in database/migrations and listed in the
 * lock, 'none' when none is there or listed, 'partial' otherwise. Also the lock and the files, as read.
 */
function migrationGroups() {
  const lock = readLock(ROOT);
  const dir = join(ROOT, MIGRATIONS);
  const files = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name) : [];
  const groups = GROUPS.map((group) => {
    const names = MIGRATION_PLAN.filter((f) => f.group === group).map((f) => f.name);
    const there = names.filter((n) => files.includes(n));
    const listed = names.filter((n) => lock.has(n));
    const frozen = there.length === names.length && listed.length === names.length;
    return { group, names, there, listed, state: frozen ? 'frozen' : there.length || listed.length ? 'partial' : 'none' };
  });
  return { lock, files, groups };
}

const newsFrozen = (groups) => groups.find((g) => g.group === 'news').state === 'frozen';

function partlyThere(g) {
  const absent = g.names.filter((n) => !g.there.includes(n));
  const unlisted = g.there.filter((n) => !g.listed.includes(n));
  const missing = [absent.join(', '), unlisted.length ? `the ${LOCK_FILE} line${unlisted.length > 1 ? 's' : ''} of ${unlisted.join(', ')}` : ''];
  return (
    `${MIGRATIONS}: the ${g.group} group is partly there (${g.there.join(', ') || 'no file'}; missing ${missing.filter(Boolean).join(' and ')}). ` +
    `Restore the missing files from git. If none was ever deployed and you mean to regenerate, delete the group's files and their lines in ${LOCK_FILE} first.`
  );
}

/** Why a group's migrations can't be written yet, or '' when its content is complete. */
function notReady(group, news) {
  if (group === 'catalogue') return '';
  if (ORIGINALS) return '--originals leaves the news translations out';
  if (news.state === 'absent') return "content/news isn't converted yet";
  if (news.state === 'complete') return '';
  return `${news.missing.length} of ${news.stats.translations + news.missing.length} translation files are missing (first: ${news.missing[0]})`;
}

/** A group about to be written must not share a number with another file: the order the files run in must stay as planned. */
function checkNumbers(g, files) {
  for (const name of g.names) {
    const other = files.find((f) => f !== name && /\.sql$/i.test(f) && number(f) === number(name));
    if (other) throw new Error(`${MIGRATIONS}/${other} takes the number of ${name}, so the ${g.group} migrations can't be written as planned`);
  }
}

function seedLine(text, cat, news) {
  let posts = `${news.stats.posts} news posts`;
  if (news.state === 'absent') posts = "no news posts (content/news isn't converted)";
  let translations = `${news.stats.translations} news translations`;
  if (ORIGINALS) translations = 'no news translations (--originals)';
  else if (news.state === 'partial') translations += ` (${news.missing.length} of ${news.stats.translations + news.missing.length} files missing)`;
  return (
    `seed.sql: ${cat.stats.categories} categories, ${cat.stats.products} products, ${cat.stats.productTranslations} product translations, ` +
    `${posts}, ${translations}, ${cat.entries.length + news.entries.length} statements, ${kb(Buffer.byteLength(text))} KB`
  );
}

function writtenLine(name, text) {
  const m = measure(text);
  const ddl = MIGRATION_PLAN.find((f) => f.name === name).kind === 'ddl';
  return `✓ wrote ${MIGRATIONS}/${name}: ${m.statements} statements, ${kb(m.bytes, 1)} KB, ${ddl ? 'schema only' : 'one batch (limit 378 / 400 KB)'}; frozen`;
}

function check(text, cat, news) {
  const { groups } = migrationGroups();
  const problems = [];
  const current = existsSync(join(ROOT, SEED)) ? readFileSync(join(ROOT, SEED), 'utf8') : null;
  if (ORIGINALS && newsFrozen(groups)) problems.push(MIXED);
  else if (current === null) problems.push(`${SEED} is missing: run ${seedCommand()}`);
  else if (current !== text) {
    // Between the two passes seed.sql holds the news originals alone, while plain seed:check reads the translations.
    const originals = () => renderSeed([...cat.entries, ...newsRows({ translations: false, root: ROOT }).entries]);
    const originalsOnly = !ORIGINALS && news.stats.translations > 0 && current === originals();
    problems.push(
      originalsOnly
        ? `${SEED} is out of date: it holds the news originals without translations, as npm run seed -- --originals writes it ` +
            `(npm run seed:check -- --originals checks it so). npm run seed adds the ${news.stats.translations} translations content/news has.`
        : `${SEED} is out of date: run ${seedCommand()}`,
    );
  }
  const states = [];
  for (const g of groups) {
    const why = notReady(g.group, news);
    if (g.state === 'partial') problems.push(partlyThere(g));
    else if (g.state === 'none' && !why) problems.push(`the ${g.group} content is complete but its migrations aren't written: run ${seedCommand('--migrations')}`);
    states.push(`${g.group} migrations ${g.state === 'frozen' ? 'frozen' : `not written${why ? `: ${why}` : ''}`}`);
  }
  if (problems.length) {
    for (const p of problems) console.error(`seed:check: ${p}`);
    process.exit(1);
  }
  const statements = cat.entries.length + news.entries.length;
  console.log(`seed:check: seed.sql current (${statements} statements${ORIGINALS ? ', news from the originals alone' : ''}); ${states.join('; ')}`);
}

/** seed.sql, then with --migrations each complete group not written yet, frozen. Everything is rendered before anything is written. */
function write(text, cat, news) {
  const { lock, files, groups } = migrationGroups();
  if (ORIGINALS && newsFrozen(groups)) throw new Error(MIXED);
  const report = []; // in plan order: a note ('• …') or the name of a file to write
  const out = new Map();
  if (MIGRATE) {
    const entries = { catalogue: cat.entries, news: news.entries };
    for (const g of groups) {
      if (g.state === 'partial') throw new Error(partlyThere(g));
      const why = notReady(g.group, news);
      if (g.state === 'frozen') report.push(`• ${g.group} migrations already written and frozen: ${g.names[0]} to ${g.names.at(-1)}`);
      else if (why) report.push(`• ${g.group} migrations not written: ${why}`);
      else {
        checkNumbers(g, files);
        const schemaText = readFileSync(join(ROOT, 'database/schema.sql'), 'utf8');
        for (const [name, fileText] of renderGroup(g.group, entries[g.group], schemaText)) {
          out.set(name, fileText);
          report.push(name);
        }
      }
    }
    // appendLock refuses a lock out of the controller's order, but only once the files are written: check it first.
    const names = [...lock.keys(), ...out.keys()];
    for (let i = 1; i < names.length; i++) {
      if (controllerOrder(names[i - 1], names[i]) >= 0) throw new Error(`${LOCK_FILE} would list ${names[i]} after ${names[i - 1]}: it keeps the controller's order`);
    }
  }

  writeFileSync(join(ROOT, SEED), text);
  console.log(seedLine(text, cat, news));
  if (out.size) {
    mkdirSync(join(ROOT, MIGRATIONS), { recursive: true });
    const locked = [];
    for (const [name, fileText] of out) {
      const bytes = Buffer.from(fileText, 'utf8');
      writeFileSync(join(ROOT, MIGRATIONS, name), bytes);
      locked.push({ name, sha1: sha1(bytes) });
    }
    appendLock(ROOT, locked);
  }
  for (const r of report) console.log(out.has(r) ? writtenLine(r, out.get(r)) : r);
}

try {
  if (!CHECK) validateCatalogue();
  const images = await catalogueImages();
  const cat = catalogueRows({ images, root: ROOT });
  const news = newsRows({ translations: !ORIGINALS, root: ROOT });
  const text = renderSeed([...cat.entries, ...news.entries]);
  (CHECK ? check : write)(text, cat, news);
} catch (e) {
  console.error(`${CHECK ? 'seed:check' : 'seed'}: ${e.message}`);
  process.exit(1);
}
