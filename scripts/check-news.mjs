// npm run check:news: the news originals content/news/<slug>.json and their seed
// translations content/news/<slug>.<lang>.json, against the rules of scripts/lib/news-check.mjs and, when
// it is there, the news glossary (content/glossary/news.md).
//   node scripts/check-news.mjs                       everything; all 132 translations must exist
//   node scripts/check-news.mjs --partial             the same, but a missing translation is no problem
//   node scripts/check-news.mjs --lang fr [--partial] the originals and the French translations
//   node scripts/check-news.mjs covid-19.fr ...       the originals and the named translations only
//   node scripts/check-news.mjs --stamp [--lang fr | covid-19.fr ...]   write each file's excerpt and missing hashes
//   node scripts/check-news.mjs --restamp covid-19.fr ...               take every hash of the named files anew
// The check writes nothing. --stamp and --restamp read and write only the files they are given (--stamp with
// neither --lang nor names: every translation), so a translator stamps only their own files. They leave alone a
// file that fails T1, has unknown keys or lacks a key the stamp does not write (T3).
// Exit code: 0 when all is good, 1 on any problem, 2 for bad arguments.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LANGS, NEWS_DIR, ORIGINAL_RE, ROOT, TRANSLATION_RE, jsonText, readOriginals } from './lib/news.mjs';
import { checkOriginal, checkOriginalSet, checkTranslation, parseArgs, parseGlossary, stamp, stampProblems, t1Missing } from './lib/news-check.mjs';

const USAGE = `usage: node scripts/check-news.mjs [--partial] [--lang <l> | <slug>.<lang> ...]
       node scripts/check-news.mjs --stamp [--lang <l> | <slug>.<lang> ...]
       node scripts/check-news.mjs --restamp <slug>.<lang> ...`;

const args = parseArgs(process.argv.slice(2));
if (args.error) {
  console.error(`check:news: ${args.error}\n${USAGE}`);
  process.exit(2);
}
if (args.help) {
  console.log(USAGE);
  process.exit(0);
}

const NEWS = 'content/news';
const GLOSSARY = 'content/glossary/news.md';
const problems = new Map();
const report = (where, list) => {
  if (list.length) problems.set(where, [...(problems.get(where) ?? []), ...list]);
};

/** Prints the problems by file, at most 60 each (as check-i18n.mjs does), and returns how many there are. */
function printProblems() {
  let n = 0;
  for (const [where, list] of problems) {
    n += list.length;
    console.error(`\n${where}: ${list.length} problem(s)`);
    for (const p of list.slice(0, 60)) console.error(`  ✗ ${p}`);
    if (list.length > 60) console.error(`  … and ${list.length - 60} more`);
  }
  return n;
}

/** One translation file: { file, text, data, error }. text is null when the file does not exist. */
function readTranslation(file) {
  const path = join(NEWS_DIR, file);
  if (!existsSync(path)) return { file, text: null, data: null, error: 'the file does not exist' };
  const text = readFileSync(path, 'utf8');
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { file, text, data: null, error: `the file is not valid JSON: ${e.message}` };
  }
  const isObject = data !== null && typeof data === 'object' && !Array.isArray(data);
  return { file, text, data: isObject ? data : null, error: isObject ? null : 'the file is not a JSON object' };
}

/** The files under `dir` as '<base>/<path>' → size in bytes. */
function filesUnder(dir, base) {
  const out = new Map();
  if (!existsSync(dir)) return out;
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, d.name);
    if (d.isDirectory()) for (const [k, v] of filesUnder(path, `${base}/${d.name}`)) out.set(k, v);
    else out.set(`${base}/${d.name}`, statSync(path).size);
  }
  return out;
}

const originals = readOriginals();
const posts = new Map(originals.filter((e) => e.data).map((e) => [e.slug, e.data]));
const inFolder = readdirSync(NEWS_DIR);
// The translations this run reads: the named ones, one language's, or all. Other files are never opened.
const files = args.names.length
  ? args.names.map((name) => `${name}.json`)
  : inFolder.filter((f) => TRANSLATION_RE.test(f) && (!args.lang || TRANSLATION_RE.exec(f)[2] === args.lang)).sort();
const entries = files.map(readTranslation);

if (args.mode === 'check') {
  const ctx = { files: filesUnder(join(ROOT, 'public/files/news'), '/files/news') };
  for (const e of originals) report(`${NEWS}/${e.file}`, checkOriginal(e, ctx));
  report(NEWS, checkOriginalSet(originals, ctx));

  let glossary = null;
  if (!existsSync(join(ROOT, GLOSSARY))) console.log(`check:news: no ${GLOSSARY}, so rules T10, T11 and T13 are skipped`);
  else {
    glossary = parseGlossary(readFileSync(join(ROOT, GLOSSARY), 'utf8'));
    report(GLOSSARY, glossary.problems);
  }

  for (const e of entries) {
    report(`${NEWS}/${e.file}`, e.text === null ? [`T1: ${e.file} does not exist`] : checkTranslation(e, posts, glossary));
  }
  if (!args.lang && !args.names.length) {
    report(NEWS, inFolder.filter((f) => !ORIGINAL_RE.test(f) && !TRANSLATION_RE.test(f)).map((f) => `T1: ${f} is neither an original nor a translation`));
  }
  if (!args.partial && !args.names.length) report(NEWS, t1Missing([...posts.values()], new Set(files), args.lang ? [args.lang] : LANGS));

  const n = printProblems();
  console.log(`check:news: ${originals.length} originals, ${entries.length} translations${n ? ` — ${n} problem(s)` : ' — all good'}`);
  process.exit(n ? 1 : 0);
}

// --stamp and --restamp.
const restamp = args.mode === 'restamp';
let written = 0;
let current = 0;
for (const e of entries) {
  const where = `${NEWS}/${e.file}`;
  if (e.text === null) {
    report(where, [`T1: ${e.file} does not exist`]);
    continue;
  }
  const why = stampProblems(e, posts);
  if (why.length) {
    report(where, why);
    continue;
  }
  const text = jsonText(stamp(e.data, posts.get(TRANSLATION_RE.exec(e.file)[1]), { restamp }));
  if (text === e.text) {
    current++;
    continue;
  }
  // A translator may have saved the file since it was read: then it is left as it is.
  const path = join(NEWS_DIR, e.file);
  if (readFileSync(path, 'utf8') !== e.text) {
    report(where, ['the file changed while it was being stamped: run the command again']);
    continue;
  }
  writeFileSync(path, text);
  written++;
  console.log(`${restamp ? 'restamped' : 'stamped'} ${where}`);
}
const n = printProblems();
console.log(`check:news --${args.mode}: ${written} file(s) written, ${current} already current${n ? ` — ${n} problem(s)` : ''}`);
process.exit(n ? 1 : 0);
