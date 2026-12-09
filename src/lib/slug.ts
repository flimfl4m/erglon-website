// Slugs made from titles, the TypeScript half. private/lib/Slug.php is the PHP half; both must
// give the same slug for every case of tests/fixtures/slug.json. Node scripts and the admin import this file, and
// src/lib/postSlug.ts re-exports POST_SLUG_RE to the public router. So it has no imports and nothing runs when it
// loads: a public bundle keeps only the pattern.
//   1. apostrophes (' U+2018 U+2019 U+02BC) and combining marks (U+0300-U+036F) are deleted
//   2. each character goes through TRANSLIT: Cyrillic (bg, ru, uk) and Latin letters with diacritics
//   3. A-Z become lowercase; every run of other characters becomes one "-"; "-" is trimmed from both ends
//   4. a slug longer than max is cut back to the last "-" that fits (one long word is cut inside)
// Characters that are in neither the table nor ASCII (Greek, emoji) disappear, so the slug can be '': the caller
// then asks for one. Only A-Z are lowercased: Unicode lowercasing differs between JavaScript and PHP hosts.

/** The longest post slug. */
export const SLUG_MAX = 120;

/** The post slug rule. Slug::POST_RE in private/lib/Slug.php is the same pattern. */
export const POST_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,119}$/;

// Slug::TABLE holds the same 220 entries in the same order. Uppercase letters map like their lowercase ones, plus İ and
// ẞ. Ukrainian letters follow the Bulgarian table (г g, и i, щ sht, х h); ä, ö, ü and ß follow ProductInput::slugify.
const TRANSLIT: Readonly<Record<string, string>> = {
  // Cyrillic: BG_LATIN of scripts/import-news.mjs, then ѝ.
  'а': 'a', 'А': 'a', 'б': 'b', 'Б': 'b', 'в': 'v', 'В': 'v', 'г': 'g', 'Г': 'g', 'д': 'd', 'Д': 'd',
  'е': 'e', 'Е': 'e', 'ж': 'zh', 'Ж': 'zh', 'з': 'z', 'З': 'z', 'и': 'i', 'И': 'i', 'й': 'y', 'Й': 'y',
  'к': 'k', 'К': 'k', 'л': 'l', 'Л': 'l', 'м': 'm', 'М': 'm', 'н': 'n', 'Н': 'n', 'о': 'o', 'О': 'o',
  'п': 'p', 'П': 'p', 'р': 'r', 'Р': 'r', 'с': 's', 'С': 's', 'т': 't', 'Т': 't', 'у': 'u', 'У': 'u',
  'ф': 'f', 'Ф': 'f', 'х': 'h', 'Х': 'h', 'ц': 'ts', 'Ц': 'ts', 'ч': 'ch', 'Ч': 'ch', 'ш': 'sh', 'Ш': 'sh',
  'щ': 'sht', 'Щ': 'sht', 'ъ': 'a', 'Ъ': 'a', 'ь': 'y', 'Ь': 'y', 'ю': 'yu', 'Ю': 'yu', 'я': 'ya', 'Я': 'ya',
  'ё': 'yo', 'Ё': 'yo', 'ы': 'y', 'Ы': 'y', 'э': 'e', 'Э': 'e', 'є': 'ye', 'Є': 'ye', 'і': 'i', 'І': 'i',
  'ї': 'yi', 'Ї': 'yi', 'ґ': 'g', 'Ґ': 'g', 'ѝ': 'i', 'Ѝ': 'i',
  // Latin letters with diacritics.
  'à': 'a', 'À': 'a', 'á': 'a', 'Á': 'a', 'â': 'a', 'Â': 'a', 'ã': 'a', 'Ã': 'a', 'å': 'a', 'Å': 'a',
  'ā': 'a', 'Ā': 'a', 'ă': 'a', 'Ă': 'a', 'ą': 'a', 'Ą': 'a', 'ä': 'ae', 'Ä': 'ae', 'æ': 'ae', 'Æ': 'ae',
  'ç': 'c', 'Ç': 'c', 'ć': 'c', 'Ć': 'c', 'č': 'c', 'Č': 'c', 'ď': 'd', 'Ď': 'd', 'đ': 'd', 'Đ': 'd',
  'ð': 'd', 'Ð': 'd', 'è': 'e', 'È': 'e', 'é': 'e', 'É': 'e', 'ê': 'e', 'Ê': 'e', 'ë': 'e', 'Ë': 'e',
  'ē': 'e', 'Ē': 'e', 'ė': 'e', 'Ė': 'e', 'ę': 'e', 'Ę': 'e', 'ě': 'e', 'Ě': 'e', 'ğ': 'g', 'Ğ': 'g',
  'ì': 'i', 'Ì': 'i', 'í': 'i', 'Í': 'i', 'î': 'i', 'Î': 'i', 'ï': 'i', 'Ï': 'i', 'ī': 'i', 'Ī': 'i',
  'į': 'i', 'Į': 'i', 'ı': 'i', 'İ': 'i', 'ł': 'l', 'Ł': 'l', 'ľ': 'l', 'Ľ': 'l', 'ĺ': 'l', 'Ĺ': 'l',
  'ñ': 'n', 'Ñ': 'n', 'ń': 'n', 'Ń': 'n', 'ň': 'n', 'Ň': 'n', 'ò': 'o', 'Ò': 'o', 'ó': 'o', 'Ó': 'o',
  'ô': 'o', 'Ô': 'o', 'õ': 'o', 'Õ': 'o', 'ō': 'o', 'Ō': 'o', 'ő': 'o', 'Ő': 'o', 'ø': 'o', 'Ø': 'o',
  'ö': 'oe', 'Ö': 'oe', 'œ': 'oe', 'Œ': 'oe', 'ŕ': 'r', 'Ŕ': 'r', 'ř': 'r', 'Ř': 'r', 'ś': 's', 'Ś': 's',
  'š': 's', 'Š': 's', 'ş': 's', 'Ş': 's', 'ș': 's', 'Ș': 's', 'ß': 'ss', 'ẞ': 'ss', 'ť': 't', 'Ť': 't',
  'ţ': 't', 'Ţ': 't', 'ț': 't', 'Ț': 't', 'ù': 'u', 'Ù': 'u', 'ú': 'u', 'Ú': 'u', 'û': 'u', 'Û': 'u',
  'ū': 'u', 'Ū': 'u', 'ů': 'u', 'Ů': 'u', 'ű': 'u', 'Ű': 'u', 'ų': 'u', 'Ų': 'u', 'ü': 'ue', 'Ü': 'ue',
  'ý': 'y', 'Ý': 'y', 'ÿ': 'y', 'Ÿ': 'y', 'ź': 'z', 'Ź': 'z', 'ż': 'z', 'Ż': 'z', 'ž': 'z', 'Ž': 'z',
  'þ': 'th', 'Þ': 'th',
  // Signs.
  'µ': 'u', '×': 'x',
};

/** A slug of at most max characters made from text, or '' when nothing in it can be written in ASCII. */
export function makeSlug(text: string, max: number = SLUG_MAX): string {
  let s = '';
  for (const ch of text.replace(/['\u{2018}\u{2019}\u{2bc}]/gu, '').replace(/[\u{300}-\u{36f}]/gu, '')) {
    s += Object.prototype.hasOwnProperty.call(TRANSLIT, ch) ? TRANSLIT[ch] : ch;
  }
  s = s
    .replace(/[A-Z]+/g, (m) => m.toLowerCase())
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (s.length > max) {
    let cut = s.slice(0, max);
    if (s[max] !== '-') {
      const i = cut.lastIndexOf('-');
      if (i > 0) cut = cut.slice(0, i);
    }
    s = cut.replace(/-+$/, '');
  }
  return s;
}
