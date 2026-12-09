import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { newsExcerpt, newsMarkdownToHtml } from '../../src/lib/markdown';
import * as C from '../../scripts/lib/news-check.mjs';
import type { FileEntry, NewsOriginal, NewsTranslation } from '../../scripts/lib/news-check.mjs';

// The rules of scripts/check-news.mjs on posts made in memory. The sound posts pass every rule;
// each broken case reports its own rule and no other. The glossary tests at the end also read content/glossary/news.md, when it is there.

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const DIR = '/files/news/proba';
const FENCE = ['```', '+--------+', '| Sensor |', '+--------+', '```'];

const BG_BODY = [
  '## Документи за кандидатстване:',
  '',
  'На 28.05.2018 г. „Ерглон“ ЕООД обяви процедура по проект **BG16RFPR001-1.001-0317-CO1** на стойност 658 618.00 лв. за доставка на сензори Thruvison.',
  'Офертите се подават в офиса на фирмата до края на месеца.',
  '',
  'Целта на проекта е ново устройство за наблюдение, което работи при всякакви условия и помага на хората да виждат повече от преди.',
  '',
  '![Сензор от тестовата партида](image:2)',
  '',
  `- [Техническа спецификация](${DIR}/spec.pdf)`,
  '- Повече за нас на [страницата за компанията](/about-us/)',
  '',
  ...FENCE,
].join('\n');

/** A sound Bulgarian original with a cover, a picture in the text, an attachment and a diagram. */
function post(changes: Partial<NewsOriginal> = {}): NewsOriginal {
  const o: NewsOriginal = {
    id: 1,
    slug: 'proba',
    title: 'Публична покана за доставка на сензори Thruvison',
    date: '2018-05-28',
    publishedAt: '2018-05-28T09:30:00Z',
    wpId: 10,
    lang: 'bg',
    official: true,
    image: `${DIR}/cover.webp`,
    imageAlt: 'Логото на „Ерглон“ ЕООД до знамето на Европейския съюз',
    imageW: 1200,
    imageH: 628,
    cover: 1,
    pictures: [
      { id: 1, src: `${DIR}/cover.webp`, width: 1200, height: 628 },
      { id: 2, src: `${DIR}/sensor.webp`, width: 800, height: 600 },
    ],
    excerpt: 'Публична покана за доставка на сензори.',
    description: 'Публична покана от 28.05.2018 г. на „Ерглон“ ЕООД',
    body: BG_BODY,
    bodyHtml: '',
    attachments: [{ id: 1, label: 'Техническа спецификация', href: `${DIR}/spec.pdf`, bytes: 1234 }],
    ...changes,
  };
  if (!('bodyHtml' in changes)) o.bodyHtml = newsMarkdownToHtml(o.body, { images: C.pictureMap(o.pictures) });
  return o;
}

/** A sound English original without pictures or attachments, for translations into Bulgarian. */
function englishPost(): NewsOriginal {
  const body = [
    'Erglon Group LTD will show its thermal cameras at Drone Security Expo in Krakow, Poland, on 7–8 October 2026.',
    '',
    'Visitors can see the TruVision 640 PRO camera and talk with the engineers about drones, sensors and the projects planned for the next year.',
  ].join('\n');
  return {
    id: 2,
    slug: 'krakow-expo',
    title: 'Erglon Group LTD at Drone Security Expo in Krakow',
    date: '2026-09-01',
    publishedAt: '2026-09-01T08:00:00Z',
    wpId: 20,
    lang: 'en',
    official: false,
    image: null,
    cover: null,
    pictures: [],
    excerpt: 'Erglon Group LTD will exhibit in Krakow.',
    body,
    bodyHtml: newsMarkdownToHtml(body),
    attachments: [],
  };
}

const ORIGINAL = post();
const ENGLISH = englishPost();
const POSTS = new Map([
  [ORIGINAL.slug, ORIGINAL],
  [ENGLISH.slug, ENGLISH],
]);
const FILES = new Map([
  [`${DIR}/cover.webp`, 100],
  [`${DIR}/sensor.webp`, 200],
  [`${DIR}/spec.pdf`, 1234],
]);

const EN_BODY = [
  '## Application documents:',
  '',
  'On 28.05.2018 Erglon EOOD opened a procedure under project **BG16RFPR001-1.001-0317-CO1** worth 658 618.00 лв. for the supply of Thruvison sensors.',
  'Tenders are submitted at the company office until the end of the month.',
  '',
  'The aim of the project is a new surveillance device that works in any conditions and helps people see more than before.',
  '',
  '![A sensor from the test batch](image:2)',
  '',
  `- [Technical specification](${DIR}/spec.pdf)`,
  '- More about us on [the company page](/about-us/)',
  '',
  ...FENCE,
].join('\n');

/** The translation as a translator writes it: no excerpt and no sourceHash (--stamp writes them). */
const TR: NewsTranslation = {
  title: 'Public invitation for the supply of Thruvison sensors',
  description: 'Public invitation of 28.05.2018 by Erglon EOOD',
  coverAlt: 'The logo of Erglon EOOD next to the flag of the European Union',
  body: EN_BODY,
  attachments: { '1': 'Technical specification' },
  origin: 'seed',
  translatedAt: '2026-12-03',
};

const TR_BG: NewsTranslation = {
  title: 'Erglon Group LTD на Drone Security Expo в Краков',
  body: [
    'Erglon Group LTD ще покаже своите термални камери на Drone Security Expo в Краков, Полша, на 7–8 октомври 2026.',
    '',
    'Посетителите могат да видят камерата TruVision 640 PRO и да говорят с инженерите за дронове, сензори и проектите, планирани за следващата година.',
  ].join('\n'),
  origin: 'seed',
  translatedAt: '2026-12-03',
};

// The French and Ukrainian cases reuse the English text: the rules see letters, figures and structure, not language.
const GLOSSARY = C.parseGlossary(
  [
    '# Test glossary',
    '',
    '## Kept as written',
    '',
    '```',
    'Thruvison',
    'Erglon Group LTD',
    'Drone Security Expo',
    'TruVision 640 PRO',
    '```',
    '',
    '## Fixed renderings',
    '',
    '| Original | en | fr | de | uk | it | es | bg |',
    '|---|---|---|---|---|---|---|---|',
    '| Ерглон | Erglon | Erglon | Erglon | – | Erglon | Erglon | – |',
    '| ЕООД | EOOD | EOOD | EOOD | – | EOOD | EOOD | – |',
    '| Документи за кандидатстване | Application documents | Application documents | – | – | – | – | – |',
    '| Техническа спецификация | Technical specification | Technical specification | | | | | |',
    '| Krakow | – | – | – | – | – | – | Краков |',
    '',
  ].join('\n'),
);

/** A translation file as check-news reads it. Stamped (derived excerpt, current hashes) unless raw. */
function file(name: string, t: NewsTranslation, { raw = false, original = ORIGINAL } = {}): FileEntry<NewsTranslation> {
  const data = raw ? t : C.stamp(t, original);
  return { file: name, text: C.jsonText(C.canonicalTranslation(data)), data, error: null };
}

/** The problems check-news reports for one translation file. */
function check(name: string, t: NewsTranslation, opts: { raw?: boolean; original?: NewsOriginal; posts?: Map<string, NewsOriginal> } = {}) {
  const posts = opts.posts ?? POSTS;
  const original = opts.original ?? posts.get(name.split('.')[0]) ?? ORIGINAL;
  return C.checkTranslation(file(name, t, { raw: opts.raw, original }), posts, GLOSSARY);
}

/** Every problem is of `rule`, and there is at least one. */
function only(rule: string, problems: string[]) {
  expect(problems.length).toBeGreaterThan(0);
  expect(problems.filter((p) => !p.startsWith(`${rule}:`))).toEqual([]);
}

const withBody = (t: NewsTranslation, from: string, to: string): NewsTranslation => {
  expect(t.body).toContain(from);
  return { ...t, body: t.body?.replace(from, to) };
};

describe('patterns', () => {
  it('collects figures, codes, dates, amounts, e-mail addresses and URLs', () => {
    const f = C.facts('On 28.05.2018 (24/04/2019, 14:30) BG16RFOP002-1.005-0264-C01, 3D and SD410 cost 10\u{a0}000 лв.; mail a@b.bg or see https://erglon.com/x.');
    expect([...f.DATE]).toEqual(['28.05.2018', '24/04/2019', '14:30']);
    expect([...f.CODE]).toEqual(['BG16RFOP002-1.005-0264-C01', '3D', 'SD410']);
    expect([...f.AMOUNT]).toEqual(['10 000 лв.']);
    expect([...f.EMAIL]).toEqual(['a@b.bg']);
    expect([...f.URL]).toEqual(['https://erglon.com/x']);
    expect(f.FIG.has('000')).toBe(true);
    expect([...C.facts('10,000').FIG]).toEqual([...C.facts('10 000').FIG]);
  });

  it('reads a Cyrillic look-alike capital in a code as Latin, and leaves Cyrillic words alone', () => {
    expect([...C.facts('RZ / A2\u{41c}').CODE]).toEqual(['A2M']);
    expect([...C.facts('RZ / A2M').CODE]).toEqual(['A2M']);
    expect(C.foldCodes('\u{41e}\u{41f}1 \u{415}\u{440}\u{433}\u{43b}\u{43e}\u{43d}')).toBe('\u{41e}\u{41f}1 \u{415}\u{440}\u{433}\u{43b}\u{43e}\u{43d}');
  });

  it('ends a code at any letter, and joins it to an acronym after a hyphen', () => {
    expect([...C.facts('3D-W\u{e4}rmebildgebung mit KI').CODE]).toEqual(['3D']);
    expect([...C.facts('3D-\u{437}\u{439}\u{43e}\u{43c}\u{43a}\u{430} SD410-Prozessor').CODE]).toEqual(['3D', 'SD410']);
    expect([...C.facts('3D-KI-Bildgebung').CODE]).toEqual(['3D-KI']);
  });

  it('tells terms-only values from text', () => {
    const kept = ['Linux', 'Windows', 'iOS'];
    expect(C.termsOnly('Linux, Windows и iOS', kept)).toBe(true);
    expect(C.termsOnly('658 618.00 лв.', kept)).toBe(true);
    expect(C.termsOnly('BG16RFPR001-1.001-0317-C01', kept)).toBe(true);
    expect(C.termsOnly('Опит с Linux', kept)).toBe(false);
  });

  it('finds kept terms only as whole terms', () => {
    expect(C.hasTerm('ThruVision 1280', 'ThruVision')).toBe(true);
    expect(C.hasTerm('ThruVisions', 'ThruVision')).toBe(false);
    expect(C.hasTerm('**ThruVision**', 'ThruVision')).toBe(true);
  });

  it('drops fences as the renderer finds them', () => {
    expect(C.withoutFences('a\n```text\nb\n  ```  \nc\n```\nd')).toBe('a\nc');
  });
});

describe('originals', () => {
  const entry = (o: NewsOriginal, name = `${o.slug}.json`, text?: string): FileEntry<NewsOriginal> => ({
    file: name,
    text: text ?? C.jsonText(C.canonicalOriginal(o)),
    data: o,
    error: null,
  });
  const problems = (o: NewsOriginal, { name = `${o.slug}.json`, text = undefined as string | undefined, files = FILES } = {}) => [
    ...C.checkOriginal(entry(o, name, text), { files }),
    ...C.checkOriginalSet([entry(o, name, text)], { files }),
  ];

  it('passes a sound original', () => {
    expect(problems(ORIGINAL)).toEqual([]);
    expect(C.checkOriginalSet([entry(ORIGINAL), entry(ENGLISH)], { files: FILES })).toEqual([]);
  });

  it('O1: the slug is the file stem', () => only('O1', problems(ORIGINAL, { name: 'other.json' })));
  it('O2: the keys in order', () => {
    const { id, slug, ...rest } = ORIGINAL;
    only('O2', problems(ORIGINAL, { text: C.jsonText({ slug, id, ...rest }) }));
  });
  it('O3: id order is publishing order', () => {
    const swapped = [entry(post({ id: 2 })), entry({ ...ENGLISH, id: 1 })];
    only('O3', C.checkOriginalSet(swapped, { files: FILES }));
  });
  it('O4: date is the day of publishedAt', () => only('O4', problems(post({ date: '2018-05-29' }))));
  it('O5: official is a boolean', () => only('O5', problems(post({ official: 'yes' as unknown as boolean }))));
  it('O6: each picture is on disk', () => {
    const files = new Map(FILES);
    files.delete(`${DIR}/sensor.webp`);
    only('O6', problems(ORIGINAL, { files }));
  });
  it('O6: the picture ids run without a gap', () => {
    const pictures = [ORIGINAL.pictures[0], { ...ORIGINAL.pictures[1], id: 3 }];
    only('O6', problems(post({ pictures, body: BG_BODY.replace('image:2', 'image:3') })));
  });
  it('O7: the cover is the first picture', () => only('O7', problems(post({ imageW: 1000 }))));
  it('O8: the body shows only the post\'s own pictures', () => only('O8', problems(post({ body: `${BG_BODY}\n\n![Друга](image:9)` }))));
  it('O9: the body renders to bodyHtml', () => only('O9', problems(post({ bodyHtml: ORIGINAL.bodyHtml.replace('Целта', 'Смисълът') }))));
  it('O10: bytes is the file size', () => only('O10', problems(post({ attachments: [{ ...ORIGINAL.attachments[0], bytes: 999 }] }))));
  it('O10: the attachment ids run without a gap', () => only('O10', problems(post({ attachments: [{ ...ORIGINAL.attachments[0], id: 2 }] }))));
  it('O11: no file is left over', () => only('O11', problems(ORIGINAL, { files: new Map([...FILES, [`${DIR}/old.pdf`, 5]]) })));
  it('O12: the admin\'s limits and one-line fields', () => {
    only('O12', problems(post({ title: `Публична покана ${'а'.repeat(180)}` })));
    only('O12', problems(post({ excerpt: 'Публична  покана.' })));
  });
});

describe('translations', () => {
  it('passes sound translations into English, French, Ukrainian and Bulgarian', () => {
    expect(check('proba.en.json', TR)).toEqual([]);
    expect(check('proba.fr.json', TR)).toEqual([]);
    expect(check('proba.uk.json', TR)).toEqual([]);
    expect(check('krakow-expo.bg.json', TR_BG)).toEqual([]);
  });

  it('T1: names, originals, languages and the complete set', () => {
    only('T1', check('proba.bg.json', TR));
    expect(C.t1('nope.en.json', POSTS)).toEqual(['T1: there is no original content/news/nope.json']);
    only('T1', C.t1('proba.xx.json', POSTS));
    expect(C.t1Missing([ORIGINAL], new Set(['proba.en.json']), ['en', 'fr', 'bg'])).toEqual(['T1: proba.fr.json is missing']);
    expect(C.t1Missing([ORIGINAL], new Set(['proba.en.json', 'proba.fr.json']), ['en', 'fr', 'bg'])).toEqual([]);
  });

  it('T2: the keys in order', () => {
    const { excerpt, ...rest } = C.stamp(TR, ORIGINAL);
    const text = C.jsonText({ excerpt, ...rest });
    const problems = C.checkTranslation({ file: 'proba.en.json', text, data: JSON.parse(text), error: null }, POSTS, GLOSSARY);
    only('T2', problems);
    expect(problems[0]).toMatch(/order/);
  });

  it('T3: coverAlt for a post with a cover', () => {
    const t = { ...TR };
    delete t.coverAlt;
    only('T3', check('proba.en.json', t));
  });

  it('T4: no HTML in a title', () => only('T4', check('proba.en.json', { ...TR, title: 'Public invitation for the supply of <b>Thruvison</b> sensors' })));

  it('T5: the excerpt is derived from the body', () => {
    only('T5', check('proba.en.json', { ...C.stamp(TR, ORIGINAL), excerpt: 'Public invitation.' }, { raw: true }));
  });

  it('T6: a hash taken of an older original', () => {
    const changed = post({ title: 'Публична покана за доставка на сензори Thruvison (обновена)' });
    const problems = C.checkTranslation(file('proba.en.json', TR), new Map([['proba', changed]]), GLOSSARY);
    only('T6', problems);
    expect(problems[0]).toMatch(/--restamp proba\.en/);
  });

  it('T7: a dropped href, and a changed picture id', () => {
    only('T7', check('proba.en.json', withBody(TR, '[the company page](/about-us/)', 'the company page')));
    only('T7', check('proba.en.json', withBody(TR, 'image:2', 'image:1')));
  });

  it('T8: the link text of an attachment is its label', () => {
    only('T8', check('proba.en.json', withBody(TR, '[Technical specification]', '[Technical specification (PDF)]')));
  });

  it('T9: amounts, dates and codes as written', () => {
    only('T9', check('proba.en.json', withBody(TR, '658 618.00 лв.', '658 618 BGN')));
    only('T9', check('proba.en.json', withBody(TR, 'On 28.05.2018', 'On 28 May 2018')));
    only('T9', check('proba.en.json', withBody(TR, '0317-CO1', '0317-C01')));
  });

  it('T10: a kept term stays', () => only('T10', check('proba.en.json', withBody(TR, 'Thruvison sensors', 'ThruVision sensors'))));

  it('T11: a fixed rendering', () => only('T11', check('proba.en.json', withBody(TR, 'Erglon EOOD opened', 'Erglon Ltd opened'))));

  it('T12: letters of the language', () => {
    only('T12', check('proba.uk.json', withBody(TR, 'the company page', 'сайтът')));
    only('T12', check('krakow-expo.bg.json', withBody(TR_BG, 'с инженерите', 'с інженерите')));
    only('T12', check('proba.fr.json', withBody(TR, 'Thruvison sensors', 'Thruvison сензори')));
  });

  it('T13: a paragraph left in the original language', () => {
    const bg = 'Целта на проекта е ново устройство за наблюдение, което работи при всякакви условия и помага на хората да виждат повече от преди.';
    const problems = check('proba.uk.json', withBody(TR, 'The aim of the project is a new surveillance device that works in any conditions and helps people see more than before.', bg));
    only('T13', problems);
    expect(problems).toHaveLength(1);
  });

  it('without a glossary, T10, T11 and T13 are skipped', () => {
    const bg = 'Целта на проекта е ново устройство за наблюдение, което работи при всякакви условия и помага на хората да виждат повече от преди.';
    const t = withBody(TR, 'The aim of the project is a new surveillance device that works in any conditions and helps people see more than before.', bg);
    expect(C.checkTranslation(file('proba.uk.json', t, { original: ORIGINAL }), POSTS, null)).toEqual([]);
  });

  it('T14: no mock output', () => only('T14', check('proba.en.json', { ...TR, title: '[fr] Public invitation for the supply of Thruvison sensors' })));

  it('T15: a body at half the length', () => {
    const short = [
      '## Application documents:',
      '',
      'On 28.05.2018 Erglon EOOD: **BG16RFPR001-1.001-0317-CO1**, 658 618.00 лв., Thruvison.',
      'Tenders: office.',
      '',
      'A new device.',
      '',
      '![A sensor](image:2)',
      '',
      `- [Technical specification](${DIR}/spec.pdf)`,
      '- About [us](/about-us/)',
      '',
      ...FENCE,
    ].join('\n');
    only('T15', check('proba.en.json', { ...TR, body: short }));
  });

  it('T16: the admin\'s limits and one-line fields', () => {
    only('T16', check('proba.en.json', { ...TR, coverAlt: 'The logo of Erglon EOOD next to the  flag of the European Union' }));
    expect(C.t16({ ...TR, title: 'x'.repeat(191) })).toEqual(['T16: title has 191 characters; the admin saves at most 190']);
    expect(C.t16({ ...TR, title: 'x'.repeat(190) })).toEqual([]);
  });
});

describe('--stamp and --restamp', () => {
  it('writes the excerpt and the hashes; a second stamp changes nothing', () => {
    const once = C.stamp(TR, ORIGINAL);
    expect(once.excerpt).toBe(newsExcerpt(EN_BODY));
    expect(once.sourceHash).toEqual(C.expectedHashes(ORIGINAL, once));
    expect(Object.keys(once)).toEqual(['title', 'excerpt', 'description', 'coverAlt', 'body', 'attachments', 'origin', 'sourceHash', 'translatedAt']);
    expect(C.jsonText(C.stamp(once, ORIGINAL))).toBe(C.jsonText(once));
  });

  it('--stamp never changes a hash; --restamp takes every hash anew', () => {
    const old = C.stamp(TR, ORIGINAL);
    const changed = post({ title: 'Нова публична покана за доставка на сензори Thruvison' });
    expect(C.stamp(old, changed).sourceHash).toEqual(old.sourceHash);
    const again = C.stamp(old, changed, { restamp: true });
    expect(again.sourceHash).toEqual(C.expectedHashes(changed, again));
    expect(again.sourceHash?.title).not.toBe(old.sourceHash?.title);
  });

  it('--stamp drops the hash of a field the file does not have', () => {
    const t = { ...C.stamp(TR, ORIGINAL) };
    delete t.description;
    expect(Object.keys(C.stamp(t, ORIGINAL).sourceHash ?? {})).toEqual(['title', 'excerpt', 'coverAlt', 'body', 'attachments']);
  });

  it('leaves alone a file with an unknown slug, unknown keys or a missing key', () => {
    const entry = (name: string, t: NewsTranslation) => file(name, t, { raw: true });
    expect(C.stampProblems(entry('proba.en.json', TR), POSTS)).toEqual([]);
    only('T1', C.stampProblems(entry('nope.en.json', TR), POSTS));
    expect(C.stampProblems(entry('proba.en.json', { ...TR, notes: 'x' }), POSTS)).toEqual(['T2: unknown key(s) notes']);
    only('T3', C.stampProblems(entry('proba.en.json', { ...TR, body: undefined }), POSTS));
  });

  it('--restamp takes file names only', () => {
    expect(C.parseArgs(['--restamp']).error).toBeTruthy();
    expect(C.parseArgs(['--restamp', '--lang', 'fr']).error).toBeTruthy();
    expect(C.parseArgs(['--restamp', 'content/news/proba.en.json', 'proba.fr'])).toMatchObject({ mode: 'restamp', names: ['proba.en', 'proba.fr'] });
  });
});

describe('command line', () => {
  it('reads the modes, --lang and file names', () => {
    expect(C.parseArgs([])).toEqual({ mode: 'check', partial: false, lang: null, names: [], help: false });
    expect(C.parseArgs(['--lang', 'fr', '--partial'])).toMatchObject({ mode: 'check', partial: true, lang: 'fr' });
    expect(C.parseArgs(['--stamp', '--lang=de'])).toMatchObject({ mode: 'stamp', lang: 'de', names: [] });
    expect(C.parseArgs(['--stamp', 'covid-19.fr', 'covid-19.fr.json'])).toMatchObject({ mode: 'stamp', names: ['covid-19.fr'] });
  });

  it('refuses bad arguments', () => {
    for (const argv of [['--lang', 'ru'], ['--lang'], ['--bogus'], ['covid-19'], ['--lang', 'fr', 'covid-19.fr'], ['--stamp', '--restamp', 'covid-19.fr']]) {
      expect(C.parseArgs(argv).error, argv.join(' ')).toBeTruthy();
    }
  });
});

describe('the glossary', () => {
  it('reads the two machine-read sections', () => {
    expect(GLOSSARY.problems).toEqual([]);
    expect(GLOSSARY.kept).toEqual(['Thruvison', 'Erglon Group LTD', 'Drone Security Expo', 'TruVision 640 PRO']);
    expect(GLOSSARY.fixed[0]).toEqual({ original: 'Ерглон', cells: { en: 'Erglon', fr: 'Erglon', de: 'Erglon', uk: null, it: 'Erglon', es: 'Erglon', bg: null } });
    expect(GLOSSARY.fixed[3].cells.de).toBeNull();
  });

  it('reports missing and malformed sections', () => {
    expect(C.parseGlossary('# Empty\n').problems).toHaveLength(2);
    const bad = C.parseGlossary('## Kept as written\n\n```\nNATO\n\n## Fixed renderings\n\n| Original | en |\n|---|---|\n| a | b |\n');
    expect(bad.problems).toEqual([
      'the fenced block of "## Kept as written" is not closed',
      'the Fixed renderings table must start with | Original | en | fr | de | uk | it | es | bg |',
    ]);
  });

  // The project's news glossary, when the copy has it.
  const GLOSSARY_FILE = join(ROOT, 'content/glossary/news.md');
  describe.skipIf(!existsSync(GLOSSARY_FILE))('content/glossary/news.md', () => {
    const real = C.parseGlossary(existsSync(GLOSSARY_FILE) ? readFileSync(GLOSSARY_FILE, 'utf8') : '');
    const originals: NewsOriginal[] = readdirSync(join(ROOT, 'content/news'))
      .filter((f) => /^[a-z0-9-]+\.json$/.test(f))
      .map((f) => JSON.parse(readFileSync(join(ROOT, 'content/news', f), 'utf8')));
    const texts = originals.flatMap((o) => [o.title, o.description ?? '', o.imageAlt ?? '', ...o.attachments.map((a) => a.label), C.bodyText(o.body, o.pictures)]);

    it('content/glossary/news.md parses without problems', () => {
      expect(real.problems).toEqual([]);
      expect(real.kept).toContain('NATO');
      expect(real.kept).toContain('Thruvison');
      expect(real.fixed.find((r) => r.original === 'ЕООД')?.cells).toMatchObject({ en: 'EOOD', uk: 'ЕООД', bg: null });
    });

    // A row whose Original occurs nowhere checks nothing: most likely a typo, such as a Latin letter in a Cyrillic word.
    it('every Original cell of the glossary occurs in an original', () => {
      expect(real.fixed.filter((r) => !texts.some((s) => s.includes(r.original))).map((r) => r.original)).toEqual([]);
    });

    it('no fixed rendering of a Bulgarian original is in Cyrillic outside Ukrainian, and none uses a code or figure', () => {
      for (const row of real.fixed) {
        for (const [lang, cell] of Object.entries(row.cells)) {
          if (cell === null) continue;
          if (lang !== 'uk' && lang !== 'bg') expect(cell, `${row.original} ${lang}`).not.toMatch(/[\u{400}-\u{4ff}]/u);
          expect(C.facts(cell).FIG.size, `${row.original} ${lang}`).toBe(0);
        }
      }
    });
  });
});
