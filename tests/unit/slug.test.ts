import { describe, expect, it } from 'vitest';
import { makeSlug, POST_SLUG_RE, SLUG_MAX } from '../../src/lib/slug';
import { slugify } from '../../src/admin/editor/draft';
import fixture from '../fixtures/slug.json';

// The same fixture is checked against private/lib/Slug.php by tests/php/slug_test.php. To add a case, edit
// tests/fixtures/slug-cases.mjs, then run node --experimental-strip-types tests/fixtures/make-slug.mjs.
interface SlugCase {
  text: string;
  max?: number;
  slugify?: string;
  table?: boolean;
  slug: string;
}

const cases = fixture as SlugCase[];
/** Words of a-z and 0-9 joined by single hyphens: what makeSlug returns unless it returns ''. */
const SHAPE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ARTICLE = 'the-evolution-of-compact-thermal-cores-and-ai-enhanced-multi-spectrum-vision-for-tactical-dominance';
function label(c: SlugCase, i: number): string {
  return `${i + 1}: ${JSON.stringify(c.text).slice(0, 60)}${c.max === undefined ? '' : ` (max ${c.max})`}`;
}

describe('makeSlug (shared fixture)', () => {
  cases.forEach((c, i) => {
    it(label(c, i), () => {
      const max = c.max ?? SLUG_MAX;
      expect(makeSlug(c.text, c.max)).toBe(c.slug);
      if (c.slug !== '') {
        expect(c.slug).toMatch(SHAPE);
        expect(c.slug.length).toBeLessThanOrEqual(max);
        if (max <= SLUG_MAX) expect(c.slug).toMatch(POST_SLUG_RE);
      }
      expect(makeSlug(c.slug, c.max)).toBe(c.slug);
    });
  });
});

describe('product and category names keep their slug', () => {
  const products = cases.filter((c) => c.slugify !== undefined);
  it('the fixture holds the 33 names of content/catalog', () => {
    expect(products).toHaveLength(33);
  });
  for (const c of products) {
    it(c.text, () => {
      expect(makeSlug(c.text, 80)).toBe(c.slugify);
      // The admin's product helper, whichever helper it is built on.
      expect(slugify(c.text)).toBe(c.slugify);
    });
  }
  it('the product helper transliterates Cyrillic', () => {
    // The old editor helper gave '' here.
    expect(slugify('Тест категория')).toBe('test-kategoriya');
  });
});

describe('the transliteration table', () => {
  const table = cases.find((c) => c.table === true);
  const keys = table ? table.text.split(' ') : [];

  it('has a fixture case with all 220 keys, one slug part each', () => {
    expect(keys).toHaveLength(220);
    expect(table?.slug.split('-')).toHaveLength(keys.length);
  });

  it('transliterates exactly the characters of that case', () => {
    // Any other character outside ASCII disappears, so a non-empty slug marks a table key.
    const found: string[] = [];
    for (let cp = 0x80; cp <= 0xffff; cp++) {
      if (cp >= 0xd800 && cp <= 0xdfff) continue;
      const ch = String.fromCharCode(cp);
      if (makeSlug(ch) !== '') found.push(ch);
    }
    expect(found).toEqual([...keys].sort());
  });
});

describe('makeSlug (explicit expectations)', () => {
  const expected: [string, string][] = [
    ['Доставка на сензори', 'dostavka-na-senzori'],
    ['Хардуерен Инженер', 'hardueren-inzhener'],
    ['Технически мениджър проект', 'tehnicheski-menidzhar-proekt'],
    [
      'Erglon Group LTD ще участва в престижния AmCham AUSA Defense Forum',
      'erglon-group-ltd-shte-uchastva-v-prestizhniya-amcham-ausa-defense-forum',
    ],
    ['тхруежисион поситионс', 'thruezhision-positions'],
    ['Розробка інноваційного пристрою', 'rozrobka-innovatsiynogo-pristroyu'],
    ['Зустріч у Києві: ґрунт, їжа, єдність', 'zustrich-u-kiyevi-grunt-yizha-yednisty'],
    ['М\u{2019}ясо і пам\'ять', 'myaso-i-pamyaty'],
    ['Müller & Söhne: Größe ÄÖÜ ẞ', 'mueller-soehne-groesse-aeoeue-ss'],
    ['Cafe\u{301} re\u{301}sume\u{301}', 'cafe-resume'],
    ['The Evolution of Compact Thermal Cores and AI\u{2011}Enhanced Multi\u{2011}Spectrum Vision for Tactical Dominance', ARTICLE],
    ['Ελληνικά', ''],
    ['', ''],
  ];
  for (const [text, slug] of expected) {
    it(`${JSON.stringify(text).slice(0, 60)} gives ${JSON.stringify(slug)}`, () => {
      expect(makeSlug(text)).toBe(slug);
    });
  }

  it('cuts a slug longer than max at the last hyphen that fits', () => {
    expect(makeSlug('a'.repeat(130))).toBe('a'.repeat(120));
    const words = makeSlug('word '.repeat(30));
    expect(words).toHaveLength(119);
    expect(words.endsWith('-word')).toBe(true);
    expect(makeSlug('x'.repeat(119) + '-y')).toBe('x'.repeat(119));
    expect(makeSlug('x'.repeat(120) + ' y')).toBe('x'.repeat(120));
  });

  it('takes the max the product helpers use', () => {
    expect(makeSlug('Müller & Söhne', 80)).toBe('mueller-soehne');
    expect(makeSlug("Erglon's TruVision 640 Kit", 80)).toBe('erglons-truvision-640-kit');
  });
});

describe('POST_SLUG_RE', () => {
  it('accepts slugs of 1 to 120 characters', () => {
    expect(SLUG_MAX).toBe(120);
    for (const s of ['a', '0', 'dostavka-na-senzori', 'bg16rfop002-1-005-0264-c01', ARTICLE, 'x'.repeat(120)]) {
      expect(s).toMatch(POST_SLUG_RE);
    }
  });

  it('refuses everything else', () => {
    for (const s of ['', '-a', 'A', 'a_b', 'a b', '\u{430}', 'x'.repeat(121), 'a\n', '/a', 'a/']) {
      expect(s).not.toMatch(POST_SLUG_RE);
    }
  });
});
