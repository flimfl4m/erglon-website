import { describe, expect, it } from 'vitest';
import {
  EXCERPT_MAX,
  NEWS_IMG_SIZES,
  NEWS_LANGS,
  NEWS_LINK_KEEP,
  localiseHref,
  markdownToHtml,
  newsExcerpt,
  newsMarkdownToHtml,
  newsText,
  type NewsImg,
} from '../../src/lib/markdown';
import { LANGS } from '../../src/lib/langs';
import { ROUTES } from '../../src/routes';
import redirects from '../../src/content/redirects.json';
import fixture from '../fixtures/markdown.json';

interface Case {
  name: string;
  profile?: string;
  md: string;
  heading?: 2 | 3 | 4;
  images?: Record<string, NewsImg>;
  lang?: string;
  html: string;
  text?: string;
  excerpt?: string;
}
// Some picture entries in the fixture are malformed on purpose, so the JSON does not fit NewsImg.
const cases = fixture as unknown as Case[];
const news = cases.filter((c) => c.profile === 'news');
const codePoints = (s: string) => Array.from(s).length;

// The same fixture is checked against private/lib/Markdown.php by tests/php/markdown_test.php.
describe('markdown-lite, product profile (shared fixture)', () => {
  for (const c of cases.filter((x) => x.profile !== 'news')) {
    it(c.name, () => {
      expect(markdownToHtml(c.md, c.heading ? { heading: c.heading } : {})).toBe(c.html);
    });
  }
  it('never emits a raw tag from input', () => {
    expect(markdownToHtml('<img src=x onerror=alert(1)>')).toBe('<p>&lt;img src=x onerror=alert(1)&gt;</p>');
  });
  it('makes links before bold, so a URL is never altered and tags nest', () => {
    expect(markdownToHtml('[a](/x**b**)')).toBe('<p><a href="/x**b**">a</a></p>');
    expect(markdownToHtml('**a [b** c](/x/) d**')).toBe('<p><strong>a <a href="/x/">b** c</a> d</strong></p>');
    expect(markdownToHtml('a *b* c')).toBe('<p>a *b* c</p>');
  });
});

describe('markdown-lite, news profile (shared fixture)', () => {
  for (const c of news) {
    it(c.name, () => {
      expect(newsMarkdownToHtml(c.md, { images: c.images ?? {}, lang: c.lang ?? 'en' })).toBe(c.html);
      expect(newsText(c.md)).toBe(c.text);
      expect(newsExcerpt(c.md)).toBe(c.excerpt);
    });
  }
});

describe('news profile', () => {
  it('renders nothing for an empty body', () => {
    expect(newsMarkdownToHtml(null)).toBe('');
    expect(newsMarkdownToHtml(undefined)).toBe('');
    expect(newsText('')).toBe('');
    expect(newsExcerpt(null)).toBe('');
  });

  it('makes em and strong, but not from a lone star or across a space', () => {
    expect(newsMarkdownToHtml('A *quiet* and **loud** and ***both*** word.')).toBe(
      '<p>A <em>quiet</em> and <strong>loud</strong> and <em><strong>both</strong></em> word.</p>',
    );
    expect(newsMarkdownToHtml('5 * 3 = 15 and 2 * 2')).toBe('<p>5 * 3 = 15 and 2 * 2</p>');
    // A documented limitation: strong cannot hold em.
    expect(newsMarkdownToHtml('**Bold with *em* inside**')).toBe('<p>**Bold with <em>em</em> inside**</p>');
    expect(newsMarkdownToHtml('[*erglon.com*](/)*.*')).toBe('<p><a href="/"><em>erglon.com</em></a><em>.</em></p>');
    expect(newsMarkdownToHtml('[a](/x**b**/)')).toBe('<p><a href="/x**b**/">a</a></p>');
  });

  it('makes h2, h3, both kinds of list and paragraphs', () => {
    expect(newsMarkdownToHtml('1. one\n2. two\n10. ten')).toBe('<ol><li>one</li><li>two</li><li>ten</li></ol>');
    expect(newsMarkdownToHtml('- a\n- b\n1. c')).toBe('<ul><li>a</li><li>b</li></ul>\n<ol><li>c</li></ol>');
    expect(newsMarkdownToHtml('## Two\n### Three\n#### Four\nmore')).toBe('<h2>Two</h2>\n<h3>Three</h3>\n<p>#### Four<br>more</p>');
  });

  it('keeps a fence verbatim: escaped, never parsed, without blank edge lines, open to the end', () => {
    expect(newsMarkdownToHtml('```\n\n  **x** <b> [a](/b/)\n\n```')).toBe('<pre tabindex="0">  **x** &lt;b&gt; [a](/b/)</pre>');
    expect(newsMarkdownToHtml('```\n```')).toBe('');
    expect(newsMarkdownToHtml('```\na\n\nb')).toBe('<pre tabindex="0">a\n\nb</pre>');
  });

  const own: Record<string, NewsImg> = {
    7: { path_base: '/files/news/dostavka-na-senzori/safinansirano-ot-eu', ext: 'webp', widths: [], width: 1200, height: 628 },
    31: { path_base: '/uploads/news/23/0123456789abcdef', ext: 'webp', widths: [1600, 480, 960], width: 1600, height: 900 },
  };

  it("renders the post's own pictures: one file for seed pictures, a srcset for uploads", () => {
    expect(newsMarkdownToHtml('![EU](image:7)', { images: own })).toBe(
      '<figure><img src="/files/news/dostavka-na-senzori/safinansirano-ot-eu.webp" alt="EU" width="1200" height="628" loading="lazy" decoding="async"></figure>',
    );
    const base = '/uploads/news/23/0123456789abcdef';
    expect(newsMarkdownToHtml('![a & b](image:31)', { images: own })).toBe(
      `<figure><img src="${base}.960.webp" srcset="${base}.480.webp 480w, ${base}.960.webp 960w, ${base}.1600.webp 1600w"` +
        ' sizes="(min-width: 960px) 880px, 92vw" alt="a &amp; b" width="1600" height="900" loading="lazy" decoding="async"></figure>',
    );
    expect(NEWS_IMG_SIZES).toBe('(min-width: 960px) 880px, 92vw');
  });

  it("renders nothing for another post's picture, a missing map or an unsafe entry", () => {
    expect(newsMarkdownToHtml('![x](image:8)', { images: own })).toBe('');
    expect(newsMarkdownToHtml('![x](image:7)')).toBe('');
    expect(newsMarkdownToHtml('![x](image:7)', { images: Object.create(own) as Record<string, NewsImg> })).toBe('');
    const ok: NewsImg = { path_base: '/files/news/x/ok', ext: 'webp', widths: [], width: 10, height: 10 };
    for (const bad of [
      { path_base: 'javascript:alert(1)//' },
      { path_base: '/files/news/x/a"b' },
      { path_base: '//evil.example/x/y' },
      { path_base: '/files/news/x/../ok' },
      { path_base: '/files/other/x/ok' },
      { ext: 'svg+xml' },
      { width: 0 },
      { width: 12.5 },
      { height: -1 },
      { width: 1e12 },
    ]) {
      expect(newsMarkdownToHtml('![x](image:1)', { images: { 1: { ...ok, ...bad } } })).toBe('');
    }
    expect(newsMarkdownToHtml('![x](image:1)', { images: { 1: ok } })).toContain('<img src="/files/news/x/ok.webp"');
  });

  it('localises site page links to the page language, and nothing else', () => {
    expect(localiseHref('/', 'bg')).toBe('/bg/');
    expect(localiseHref('/about-us/', 'bg')).toBe('/bg/about-us/');
    expect(localiseHref('/products/#thermal-cores', 'bg')).toBe('/bg/products/#thermal-cores');
    expect(localiseHref('/?q=1', 'bg')).toBe('/bg/?q=1');
    expect(localiseHref('/news/x-y/', 'bg')).toBe('/bg/news/x-y/');
    for (const href of [
      '/files/news/x/a.pdf',
      '/uploads/news/1/a.pdf',
      '/assets/x.css',
      '/george-stantchev/',
      '/bg/news/',
      '/en/',
      '/robots.txt',
      '/About-Us/',
      '/contact-us',
      'https://erglon.com/',
      'mailto:a@b.c',
    ]) {
      expect(localiseHref(href, 'bg')).toBe(href);
    }
    expect(localiseHref('/about-us/', 'en')).toBe('/about-us/');
    expect(localiseHref('/about-us/', 'xx')).toBe('/about-us/');
    expect(newsMarkdownToHtml('[a](/about-us/) [b](/files/news/x/a.pdf)', { lang: 'de' })).toBe(
      '<p><a href="/de/about-us/">a</a> <a href="/files/news/x/a.pdf">b</a></p>',
    );
  });

  it('gives the plain text of a body, without pictures', () => {
    expect(newsText('## Title\n\nA **b** [c](/d/) &amp; <e>\n![x](image:1)\n- f\n- g')).toBe('Title A b c &amp; <e> f g');
  });

  it('derives excerpts counted in code points: at most EXCERPT_MAX, cut at a word, ending in an ellipsis', () => {
    expect(EXCERPT_MAX).toBe(220);
    const long = newsExcerpt('**Lead.** ' + 'Сензорът измерва топлина в реално време. '.repeat(8));
    expect(codePoints(long)).toBe(211);
    expect(long.endsWith('време.\u2026')).toBe(true);
    const punct = newsExcerpt('x'.repeat(200) + ' abc, — ' + 'y'.repeat(40));
    expect(codePoints(punct)).toBe(205);
    expect(punct.endsWith(' abc\u2026')).toBe(true);
    expect(newsExcerpt('z'.repeat(300))).toBe('z'.repeat(219) + '\u2026');
    expect(newsExcerpt('a'.repeat(220))).toBe('a'.repeat(220));
    expect(newsExcerpt('\u{1f525}'.repeat(230))).toBe('\u{1f525}'.repeat(219) + '\u2026');
    expect(newsExcerpt('one two three', 8)).toBe('one\u2026');
  });
});

describe('news link localisation lists', () => {
  const first = (path: string) => path.split('/').filter(Boolean)[0] ?? '';
  const inEveryLang = (langs: readonly string[]) => LANGS.every((l) => langs.includes(l));
  const routeFirsts = (every: boolean) =>
    ROUTES.filter((r) => inEveryLang(r.langs) === every)
      .map((r) => first(r.pattern))
      .filter((s) => s !== '' && !s.startsWith(':'));

  it('NEWS_LANGS equals LANGS', () => {
    expect([...NEWS_LANGS]).toEqual([...LANGS]);
  });

  it('NEWS_LINK_KEEP holds the server folders, the English-only routes and the old-address stubs', () => {
    const enOnly = routeFirsts(false);
    expect(enOnly).toEqual(expect.arrayContaining(['george-stantchev', 'styleguide', 'dev']));
    const stubs = Object.keys(redirects.stubs).map(first).filter((s) => s !== 'product');
    const server = ['admin', 'api', 'assets', 'files', 'icons', 'og', 'private', 'uploads', 'x-template'];
    for (const s of [...server, ...enOnly, ...stubs]) expect(NEWS_LINK_KEEP).toContain(s);
    expect(new Set(NEWS_LINK_KEEP).size).toBe(NEWS_LINK_KEEP.length);
  });

  it('NEWS_LINK_KEEP holds no page that exists in every language', () => {
    const everyLang = routeFirsts(true);
    expect(everyLang).toEqual(expect.arrayContaining(['about-us', 'products', 'product', 'news', 'contact-us']));
    for (const s of everyLang) expect(NEWS_LINK_KEEP).not.toContain(s);
  });

  it('the fixture links every NEWS_LINK_KEEP entry in order (markdown_test.php compares the PHP list with it)', () => {
    const c = news.find((x) => x.name === 'news: localise keep list');
    const labels = [...(c?.md ?? '').matchAll(/\[([a-z0-9-]+)\]\(\/\1\/\)/g)].map((m) => m[1]);
    expect(labels).toEqual([...NEWS_LINK_KEEP]);
  });
});
