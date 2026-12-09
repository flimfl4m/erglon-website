// npm run check:i18n: every language has every key of English, no empty values, the same
// {placeholders}, and no value equal to English unless it is only names/terms/numbers or allow-listed.
// A sentence that names a language comes once per source language (the news notes and headings): in English and in
// every language, such an object has exactly the seven language codes, each a whole sentence with nothing to fill in.
// Also: the seed catalogue's translations (every field of every product and category),
// Ukrainian without Russian-only letters and Bulgarian without Ukrainian/Russian-only letters.
//   node scripts/check-i18n.mjs [--lang xx] [--strings] [--catalog]
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = join(import.meta.dirname, '..');
const I18N = join(ROOT, 'src/i18n');
const CAT = join(ROOT, 'content/catalog');
const LANGS = ['fr', 'de', 'uk', 'it', 'es', 'bg'];
const argv = process.argv.slice(2);
const only = argv.includes('--lang') ? argv[argv.indexOf('--lang') + 1] : null;
const doStrings = !argv.includes('--catalog') || argv.includes('--strings');
const doCatalog = !argv.includes('--strings') || argv.includes('--catalog');
const langs = only ? [only] : LANGS;
if (only && !LANGS.includes(only)) throw new Error('unknown language ' + only);

const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
let errors = 0;
const problems = {};
const failed = new Set(); // two rules may find the same thing: say it once
const fail = (lang, where, msg) => {
  if (failed.has(`${lang} ${where}: ${msg}`)) return;
  failed.add(`${lang} ${where}: ${msg}`);
  errors++;
  (problems[lang] ??= []).push(`${where}: ${msg}`);
};

// Terms that stay in English everywhere (11.3), names, and units: a value made only of these may equal English.
const GLOSSARY = [
  'ERGLON', 'Erglon', 'TruVision', 'TruVisionPRO', 'ERG1045', 'ERG 1045', 'Pixel Lock', 'NPU Lock', 'LWIR', 'SWIR', 'NIR', 'CMOS', 'EO/IR', 'NETD',
  'FFC', 'ISP', 'NPU', 'DSP', 'SoC', 'SDK', 'OEM', 'ODM', 'UAV', 'C-UAS', 'SWaP', 'NDAA', 'NATO', 'EU', 'USB', 'UART', 'I2C', 'SDIO', 'LVDS',
  'MIPI', 'eMMC', 'OLED', 'FLCOS', 'HDR', 'PiP', 'AI', 'Edge AI', 'VGA', 'QVGA', 'SXGA', 'XGA', 'SVGA', 'FHD', 'HD', 'PRO', 'MAX', 'Kit', 'LTD',
  'Group', 'GROUP', 'Kazanlak', 'Rozova Dolina', 'Blvd', 'Bulgaria', 'George Stantchev', 'Stantchev', 'Phoenix', 'AZ', 'LinkedIn', 'Facebook',
  'Instagram', 'WhatsApp', 'Messenger', 'Google', 'YouTube', 'Vimeo', 'Artosyn', 'IRARM', 'XTAZ', 'COMERG', 'PDF', 'KB', 'MB', 'GB', 'TOPS',
  'TOPs', 'fps', 'FPS', 'Hz', 'mK', 'µm', 'mm', 'mW', 'ms', 'km', 'MP', 'H.264', 'H.265', 'RGB', 'IR', 'GPS', 'Wi-Fi', 'WiFi', 'IP67', 'MIL-STD',
  'CEO', 'Dr.', 'Ph.D.', 'B2B', 'R&D', 'OK', 'Email', 'E-mail', 'SKU', 'Ltd.',
];

function catalogNames() {
  const out = [];
  for (const f of readdirSync(join(CAT, 'products')).filter((x) => /^[a-z0-9-]+\.json$/.test(x))) out.push(read(join(CAT, 'products', f)).name);
  return out;
}

let TERMS = null;
function onlyTerms(value) {
  TERMS ??= [...GLOSSARY, ...catalogNames()].sort((a, b) => b.length - a.length);
  let v = value.replace(/\{[a-zA-Z]+\}/g, ' ').replace(/https?:\/\/\S+|mailto:\S+|tel:\S+|[\w.+-]+@[\w-]+\.[\w.]+/g, ' ');
  // Terms first: some contain digits (ERG1045, H.264, IP67), which the number rule below would split.
  for (const t of TERMS) v = v.split(t).join(' ');
  v = v.replace(/[+]?\d[\d\s().,:/×x-]*/g, ' ');
  return !/\p{L}{3,}/u.test(v);
}

function flatten(v, prefix, out) {
  if (typeof v === 'string') out[prefix] = v;
  else if (Array.isArray(v)) v.forEach((x, i) => flatten(x, `${prefix}[${i}]`, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) flatten(x, prefix ? `${prefix}.${k}` : k, out);
  else out[prefix] = v;
  return out;
}

const placeholders = (s) => [...String(s).matchAll(/\{([a-zA-Z]+)\}/g)].map((m) => m[1]).sort().join(',');
const SCRIPT_RULES = {
  uk: { bad: /[ыэёъЫЭЁЪ]/, msg: 'Russian-only letter (ы, э, ё or ъ) in Ukrainian' },
  bg: { bad: /[іїєґыэёІЇЄҐЫЭЁ]/, msg: 'letter not used in Bulgarian (і, ї, є, ґ, ы, э or ё)' },
};

function checkText(lang, where, en, tr, allow) {
  if (typeof en !== 'string') return;
  if (typeof tr !== 'string') return fail(lang, where, 'missing');
  if (en.trim() !== '' && tr.trim() === '') return fail(lang, where, 'empty');
  if (placeholders(en) !== placeholders(tr)) fail(lang, where, `placeholders {${placeholders(tr)}} differ from English {${placeholders(en)}}`);
  if (tr === en && en.trim() !== '' && !allow && !onlyTerms(en)) fail(lang, where, `same as English: "${en.slice(0, 70)}"`);
  const rule = SCRIPT_RULES[lang];
  if (rule && rule.bad.test(tr)) fail(lang, where, rule.msg);
}

// Objects of sentences, one per source language: never a {language} put into one sentence, which would need case
// endings in uk, bg and de ("Translated from Bulgarian" is news.translatedFrom.bg).
const PER_SOURCE = ['translatedFrom', 'officialFrom', 'originalOnly', 'attachmentsIn', 'inLanguage'];
const SITE_LANGS = ['en', ...LANGS];
function perSource(lang, where, v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return;
  for (const [k, x] of Object.entries(v)) {
    const at = `${where}.${k}`;
    if (!PER_SOURCE.includes(k)) {
      perSource(lang, at, x);
      continue;
    }
    if (!x || typeof x !== 'object' || Array.isArray(x)) {
      fail(lang, at, `must hold one sentence per source language (${SITE_LANGS.join(', ')})`);
      continue;
    }
    const keys = Object.keys(x);
    const missing = SITE_LANGS.filter((l) => !keys.includes(l));
    const extra = keys.filter((l) => !SITE_LANGS.includes(l));
    if (missing.length) fail(lang, at, `no sentence for ${missing.join(', ')}`);
    if (extra.length) fail(lang, at, `${extra.join(', ')}: not a site language`);
    for (const [l, s] of Object.entries(x)) {
      if (typeof s !== 'string' || s.trim() === '') fail(lang, `${at}.${l}`, 'empty');
      else if (s.includes('{')) fail(lang, `${at}.${l}`, 'has a placeholder: write the whole sentence for this source language');
    }
  }
}

// ---------- interface strings ----------
if (doStrings) {
  // Per language: content/glossary/<lang>.allow.json, a JSON array of keys ("home.hero.title") whose value may
  // equal English for a stated reason (a brand name, a code, a word the language borrows).
  const allowFor = (lang) => {
    const f = join(ROOT, 'content/glossary', `${lang}.allow.json`);
    return existsSync(f) ? read(f) : [];
  };
  const enFiles = readdirSync(join(I18N, 'en')).filter((f) => f.endsWith('.json')).sort();
  for (const lang of langs) {
    const allow = new Set(allowFor(lang));
    const dir = join(I18N, lang);
    if (!existsSync(join(dir, 'index.ts'))) fail(lang, `src/i18n/${lang}/index.ts`, 'missing');
    for (const f of enFiles) {
      const ns = f.replace(/\.json$/, '');
      const p = join(dir, f);
      if (!existsSync(p)) {
        fail(lang, f, 'file missing');
        continue;
      }
      const en = flatten(read(join(I18N, 'en', f)), '', {});
      const tr = flatten(read(p), '', {});
      for (const k of Object.keys(en)) {
        // `key` leaves are code identifiers (data-part, data-stage), not text: they must stay exactly as in English.
        if (/(^|\.)key$/.test(k)) {
          if (tr[k] !== en[k]) fail(lang, `${ns}.${k}`, `identifier must stay "${en[k]}"`);
          continue;
        }
        checkText(lang, `${ns}.${k}`, en[k], tr[k], allow.has(`${ns}.${k}`));
      }
      for (const k of Object.keys(tr)) if (!(k in en)) fail(lang, `${ns}.${k}`, 'not in English (remove it)');
    }
  }
  // English is the model for the others, so its own per-source sentences are checked too.
  for (const lang of ['en', ...langs]) {
    for (const f of enFiles) {
      const p = join(I18N, lang, f);
      if (existsSync(p)) perSource(lang, f.replace(/\.json$/, ''), read(p));
    }
  }
}

// ---------- seed catalogue ----------
if (doCatalog) {
  const cats = read(join(CAT, 'categories.json'));
  const products = readdirSync(join(CAT, 'products'))
    .filter((f) => /^[a-z0-9-]+\.json$/.test(f))
    .map((f) => read(join(CAT, 'products', f)));
  for (const lang of langs) {
    const cf = join(CAT, `categories.${lang}.json`);
    if (!existsSync(cf)) fail(lang, `categories.${lang}.json`, 'missing');
    else {
      const tr = read(cf);
      for (const c of cats) {
        const t = tr[c.slug];
        if (!t) {
          fail(lang, `categories.${lang}.json`, `${c.slug} missing`);
          continue;
        }
        for (const k of ['name', 'intro_md', 'more_md']) if (c[k]) checkText(lang, `categories.${lang}.json ${c.slug}.${k}`, c[k], t[k], false);
      }
    }
    for (const p of products) {
      const name = `${p.slug}.${lang}.json`;
      const tf = join(CAT, 'products', name);
      if (!existsSync(tf)) {
        fail(lang, name, 'missing');
        continue;
      }
      const t = read(tf);
      checkText(lang, `${name} name`, p.name, t.name ?? '', true);
      checkText(lang, `${name} summary`, p.summary, t.summary, false);
      if (p.description_md) checkText(lang, `${name} description_md`, p.description_md, t.description_md, false);
      if (p.highlights.length && !t.highlights) fail(lang, name, 'highlights missing');
      if (p.specs.length && !t.specs) fail(lang, name, 'specs missing');
      if (p.tables.length && !t.tables) fail(lang, name, 'tables missing');
      if (p.images.length && !t.image_alts) fail(lang, name, 'image_alts missing');
      if (p.documents.length && !t.document_titles) fail(lang, name, 'document_titles missing');
      (t.image_alts ?? []).forEach((a, i) => p.images[i] && checkText(lang, `${name} image_alts[${i}]`, p.images[i].alt, a, false));
      // Spec values (numbers, units, model numbers) are copied, so only labels and titles must differ.
      (t.specs ?? []).forEach((g, i) => {
        const e = p.specs[i];
        if (!e) return;
        checkText(lang, `${name} specs[${i}].title`, e.title, g.title, false);
        g.rows.forEach((r, j) => e.rows[j] && checkText(lang, `${name} specs[${i}].rows[${j}].label`, e.rows[j].label, r.label, false));
      });
    }
    try {
      execFileSync(process.execPath, [join(ROOT, 'scripts/validate-catalog.mjs'), '--lang', lang], { stdio: 'pipe' });
    } catch (e) {
      fail(lang, 'validate-catalog', String(e.stderr || e.stdout).trim().split('\n').slice(0, 8).join(' | '));
    }
  }
}

for (const [lang, list] of Object.entries(problems)) {
  console.error(`\n${lang}: ${list.length} problem(s)`);
  for (const p of list.slice(0, 60)) console.error('  ✗ ' + p);
  if (list.length > 60) console.error(`  … and ${list.length - 60} more`);
}
console.log(`check:i18n: ${langs.join(', ')}${errors ? ` — ${errors} problem(s)` : ' — all good'}`);
process.exit(errors ? 1 : 0);
