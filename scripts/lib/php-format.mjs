// How PHP writes a date and a file size in each language. The server has no intl extension, so
// scripts/prerender.mjs writes a "format" block into dist/private/i18n/<lang>.json, and Render::date and
// Render::bytes (public/private/lib/Render.php) fill it in. The block comes from Node's ICU data and is proved before
// it is returned: with it, PHP's rules must write exactly what Intl's format() writes, space for space. A Node
// without the data, or an ICU change the block can't follow, stops the build instead of writing wrong dates.
// tests/fixtures/make-news-format.mjs imports this file too. Nothing runs on import.
import { LANG_META } from '../../src/lib/langs.ts';

/** The long date the site has always written ('August 11, 2020'), at noon UTC so that no time zone moves the day. */
const DATE_OPTIONS = { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' };

/** Days and years the date check writes in every month: one and two digits. */
const PROBE_DAYS = [1, 9, 10, 28];
const PROBE_YEARS = [2019, 2026];

/**
 * Byte counts the size check writes: each rounding edge (0.5 KB, 999.5 KB, 1 MiB, 1.05 MiB, 9.95 MiB), each grouping
 * edge (1,000 and 10,000), and the sizes tests/fixtures/news-format.json pins.
 */
const PROBE_SIZES = [
  1, 500, 511, 512, 1023, 1024, 1535, 1536, 98304, 318879, 1023487, 1023488, 1048000, 1048575, 1048576, 1101004,
  1101005, 1572864, 2097152, 2359296, 10433331, 10433332, 10485759, 12845056, 26214400, 1048576000, 1288490189,
  10737418240,
];

/** A language's Intl locale (src/lib/langs.ts), once Node is known to have its data. */
function localeOf(lang) {
  const locale = Object.hasOwn(LANG_META, lang) ? LANG_META[lang].intl : '';
  if (!locale) throw new Error(`php-format: ${lang} is not a site language`);
  if (Intl.DateTimeFormat.supportedLocalesOf([locale]).length !== 1 || Intl.NumberFormat.supportedLocalesOf([locale]).length !== 1) {
    throw new Error(`php-format: Node has no ICU data for ${locale} (it needs full ICU, the default build)`);
  }
  return locale;
}

/**
 * formatToParts(), with each part's characters taken from format(). The two can differ: V8's format() writes ICU's
 * U+202F as a plain space (uk "р.", bg "г."), formatToParts() doesn't, and PHP must write what format() wrote.
 */
function partsOf(formatter, value) {
  const text = formatter.format(value);
  const parts = [];
  let at = 0;
  for (const p of formatter.formatToParts(value)) {
    parts.push({ type: p.type, value: text.slice(at, at + p.value.length) });
    at += p.value.length;
  }
  if (at !== text.length) throw new Error(`php-format: format() and formatToParts() disagree on "${text}"`);
  return parts;
}

/** A date as the browser wrote it before PHP rendered the posts (src/lib/format.ts, now deleted): the reference. */
export function intlDate(iso, lang) {
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(localeOf(lang), DATE_OPTIONS).format(d);
}

/** A file size as the browser wrote it before (src/lib/format.ts): '' for 0, whole KB under 1 MiB, else MB with one decimal at most. */
export function intlBytes(bytes, lang) {
  if (!bytes) return '';
  const nf = new Intl.NumberFormat(localeOf(lang), { maximumFractionDigits: 1 });
  if (bytes >= 1024 * 1024) return `${nf.format(bytes / (1024 * 1024))} MB`;
  return `${nf.format(Math.max(1, Math.round(bytes / 1024)))} KB`;
}

/** Render::date's rule with a format block: '2020-08-11' gives 'August 11, 2020'. Not a real date: as it is. */
export function renderDate(f, iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const last = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  if (y < 1 || !last || d < 1 || d > last) return iso;
  const values = { '{d}': String(d), '{month}': f.months[mo - 1], '{y}': String(y) };
  return f.date.replace(/\{d\}|\{month\}|\{y\}/g, (k) => values[k]);
}

/** Render::bytes's rule with a format block, in integers like PHP: '' for 0, '583 KB', '1,024 KB', '2.3 MB'. */
export function renderBytes(f, bytes) {
  if (bytes <= 0) return '';
  const group = (n) => (n < f.groupMin ? String(n) : String(n).replace(/\B(?=(\d{3})+$)/g, f.group));
  if (bytes < 1048576) return f.kb.split('{n}').join(group(Math.max(1, Math.floor((bytes * 2 + 1024) / 2048))));
  // Tenths of a MiB, rounded half up: floor((bytes * 20 + 2^20) / 2^21), split as Render.php splits it.
  const tenths = 20 * Math.floor(bytes / 2097152) + Math.floor((20 * (bytes % 2097152) + 1048576) / 2097152);
  const n = group(Math.floor(tenths / 10)) + (tenths % 10 !== 0 ? f.decimal + (tenths % 10) : '');
  return f.mb.split('{n}').join(n);
}

/**
 * A language's format block, in the shape Render::format checks: {date, months, decimal, group, groupMin, kb, mb}.
 * date is Intl's long-date pattern with {d}, {month} and {y}. months are the 12 names as that pattern writes them
 * (genitive in Ukrainian). group goes between groups of three digits, in numbers from groupMin up: 10000 where Intl
 * leaves a lone thousand ungrouped (it, es, bg), else 1000. Before it is returned, renderDate and renderBytes with the
 * block must write every probe exactly as intlDate and intlBytes do, or this throws.
 */
export function phpFormat(lang) {
  const locale = localeOf(lang);
  const df = new Intl.DateTimeFormat(locale, DATE_OPTIONS);
  const months = [];
  let date = null;
  for (let m = 0; m < 12; m++) {
    let pattern = '';
    for (const p of partsOf(df, new Date(Date.UTC(2020, m, 15, 12)))) {
      if (p.type === 'literal') pattern += p.value;
      else if (p.type === 'day') pattern += '{d}';
      else if (p.type === 'year') pattern += '{y}';
      else if (p.type === 'month') {
        months.push(p.value);
        pattern += '{month}';
      } else throw new Error(`php-format: the ${lang} date has a "${p.type}" part`);
    }
    if (date !== null && pattern !== date) throw new Error(`php-format: the ${lang} date pattern changes with the month`);
    date = pattern;
  }
  if (['{d}', '{month}', '{y}'].some((k) => date.split(k).length !== 2)) throw new Error(`php-format: the ${lang} date pattern is "${date}"`);
  if (months.length !== 12 || new Set(months).size !== 12 || months.some((x) => !x)) throw new Error(`php-format: the ${lang} month names`);

  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const part = (n, type) => partsOf(nf, n).find((p) => p.type === type)?.value;
  const decimal = part(1.5, 'decimal');
  const group = part(1234567, 'group');
  const groupMin = [1000, 10000].find((n) => part(n, 'group') !== undefined);
  if (!decimal || !group || !groupMin) throw new Error(`php-format: the ${lang} number separators`);
  const f = { date, months, decimal, group, groupMin, kb: '{n} KB', mb: '{n} MB' };

  for (let m = 1; m <= 12; m++) {
    for (const d of PROBE_DAYS) {
      for (const y of PROBE_YEARS) {
        const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const got = renderDate(f, iso);
        const want = intlDate(iso, lang);
        if (got !== want) throw new Error(`php-format: ${lang} ${iso} would be ${JSON.stringify(got)}; Intl writes ${JSON.stringify(want)}`);
      }
    }
  }
  for (const b of PROBE_SIZES) {
    const got = renderBytes(f, b);
    const want = intlBytes(b, lang);
    if (got !== want) throw new Error(`php-format: ${lang} ${b} bytes would be ${JSON.stringify(got)}; Intl writes ${JSON.stringify(want)}`);
  }
  return f;
}
