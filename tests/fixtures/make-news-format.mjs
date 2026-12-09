// Writes tests/fixtures/news-format.json: dates and file sizes as the browser wrote them with Intl before PHP took
// over (the rules of src/lib/format.ts, now deleted, kept as intlDate and intlBytes in scripts/lib/php-format.mjs),
// pinned. Per language: the format block the build writes into dist/private/i18n/<lang>.json (phpFormat), and
// Intl's text for each date and size below. tests/php/news_test.php holds Render::format, Render::date and
// Render::bytes to them, byte for byte. Before writing, the block must give every pinned text by Render's rules
// (renderDate and renderBytes), or this stops.
// Run: node tests/fixtures/make-news-format.mjs (once; the JSON is committed, and a new Node with other ICU data
// must not change it unnoticed)
import { writeFileSync } from 'node:fs';
import { intlBytes, intlDate, phpFormat, renderBytes, renderDate } from '../../scripts/lib/php-format.mjs';
import { LANGS } from '../../src/lib/langs.ts';

/** Every month (on the 15th); covid-19's date and the newest post's; a one-digit day (three posts of 2025-09-01). */
const DATES = [
  ...Array.from({ length: 12 }, (_, i) => `2020-${String(i + 1).padStart(2, '0')}-15`),
  '2020-08-11',
  '2025-09-01',
  '2026-10-12',
];

/**
 * Ascending, as JSON keys of digits come back in that order anyway. The smallest seed DOC (98,304 B) and DOCX
 * (318,879 B); the least KB (1, 500); 583 KB; a group separator in KB (1,048,000 and 1,048,575 B, the largest size
 * still in KB); 1 MiB; one decimal (1.5 MB, and 2.25 and 12.25 MiB, which round half up); whole MB (2 MiB, 10 MB
 * from 10,485,759 B); 25 MiB, the largest attachment the admin takes.
 */
const SIZES = [1, 500, 98304, 318879, 596776, 1048000, 1048575, 1048576, 1572864, 2097152, 2359296, 10485759, 12845056, 26214400];

/** Intl's text, once the block is known to write the same by Render's rules. */
function pinned(lang, what, intl, rendered) {
  if (rendered !== intl) throw new Error(`news-format: ${lang} ${what}: the block writes ${JSON.stringify(rendered)}; Intl writes ${JSON.stringify(intl)}`);
  return intl;
}

const out = { format: {}, dates: {}, sizes: {} };
for (const lang of LANGS) {
  const f = phpFormat(lang);
  out.format[lang] = f;
  out.dates[lang] = Object.fromEntries(DATES.map((iso) => [iso, pinned(lang, iso, intlDate(iso, lang), renderDate(f, iso))]));
  out.sizes[lang] = Object.fromEntries(SIZES.map((b) => [b, pinned(lang, `${b} bytes`, intlBytes(b, lang), renderBytes(f, b))]));
}

// Spaces other than U+0020 (U+202F in French, U+00A0 in Ukrainian and Bulgarian) and invisible characters are
// written as \u escapes, so the file shows which space each language uses.
const unit = (u) => `\\u${u.charCodeAt(0).toString(16).padStart(4, '0')}`;
const json = JSON.stringify(out, null, 1).replace(/(?! )[\p{Zs}\p{Cf}]/gu, (c) => c.split('').map(unit).join(''));
writeFileSync(new URL('./news-format.json', import.meta.url), json + '\n');
console.log(`news-format.json: ${LANGS.length} languages, ${DATES.length} dates and ${SIZES.length} sizes each`);
