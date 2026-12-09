import { describe, expect, it } from 'vitest';
import {
  cleanAlt,
  emptyNewsDraft,
  insertPicture,
  localDate,
  newsTabOfError,
  pictureRefs,
  toNewsBody,
  toNewsDraft,
  withRevision,
  withStates,
} from '../../src/admin/news/draft';
import type { NewsAttachment, NewsImage, NewsPost } from '../../src/admin/types';
import { newsMarkdownToHtml } from '../../src/lib/markdown';

const image = (id: number, used_in: string[] = []): NewsImage => ({
  id,
  path_base: `/files/news/a/pic-${id}`,
  ext: 'webp',
  widths: [],
  width: 1200,
  height: 630,
  src: `/files/news/a/pic-${id}.webp`,
  srcset: '',
  large: `/files/news/a/pic-${id}.webp`,
  origin: 'seed',
  used_in,
});
const attachment = (id: number, label_i18n: Record<string, string> = {}): NewsAttachment => ({
  id,
  label: `Документ ${id}`,
  label_i18n,
  file_path: `/files/news/a/doc-${id}.pdf`,
  ext: 'pdf',
  file_bytes: 1000,
  origin: 'seed',
  linked: false,
});
const post = (over: Partial<NewsPost> = {}): NewsPost => ({
  id: 7,
  slug: 'dostavka-na-senzori',
  status: 'published',
  trashed: false,
  revision: 3,
  published_at: '2024-11-29 10:00:00',
  updated_at: '2026-12-03 10:00:00',
  created_at: '2026-12-02 00:00:00',
  source_lang: 'bg',
  official: true,
  post_date: '2024-11-29',
  title: 'Доставка на сензори',
  excerpt: null as unknown as string,
  description: null as unknown as string,
  body_md: 'Текст',
  cover_image_id: 16,
  cover_alt: 'Сензор',
  images: [image(16), image(17, ['bg'])],
  attachments: [attachment(101), attachment(102, { en: 'Contract' })],
  translations: { bg: 'source', en: 'none' },
  own: ['bg'],
  urls: {},
  url: '/bg/dostavka-na-senzori/',
  old_slugs: [],
  slug_reserved: false,
  ...over,
});

describe('the draft', () => {
  it('starts a new post today, in local time', () => {
    const d = emptyNewsDraft('bg');
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    expect(d.post_date).toBe(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`);
    expect(d).toMatchObject({ source_lang: 'bg', title: '', slug: '', excerpt: '', description: '', official: false, body_md: '' });
    // Just before midnight on the last day of a month: still that day, not the next one as UTC might say.
    expect(emptyNewsDraft('en', new Date(2026, 0, 31, 23, 59)).post_date).toBe('2026-01-31');
    expect(localDate(new Date(2027, 11, 1, 0, 0))).toBe('2027-12-01');
  });

  it('takes a saved post, empty for missing text', () => {
    expect(toNewsDraft(post({ post_date: '2024-11-29 00:00:00' }))).toEqual({
      source_lang: 'bg',
      title: 'Доставка на сензори',
      slug: 'dostavka-na-senzori',
      post_date: '2024-11-29',
      excerpt: '',
      description: '',
      official: true,
      body_md: 'Текст',
    });
  });

  it('sends every field of the original', () => {
    const d = { ...emptyNewsDraft('bg', new Date(2026, 11, 3)), title: 'Обява', slug: ' obyava ', body_md: 'Текст' };
    expect(toNewsBody(d)).toEqual({
      source_lang: 'bg',
      title: 'Обява',
      slug: 'obyava',
      post_date: '2026-12-03',
      excerpt: '',
      description: '',
      official: false,
      body_md: 'Текст',
    });
  });

  it('shows cover errors on the Pictures tab, the rest on Details', () => {
    expect(newsTabOfError('cover_alt')).toBe('pictures');
    expect(newsTabOfError('cover')).toBe('pictures');
    for (const k of ['title', 'slug', 'post_date', 'body_md', 'excerpt', 'description']) expect(newsTabOfError(k)).toBe('details');
  });
});

describe('answers and fresher copies', () => {
  it('puts the revision on top for the line of changes', () => {
    const p = post({ revision: 9 });
    expect(withRevision({ id: 7, post: p, publish: null })).toEqual({ id: 7, post: p, publish: null, revision: 9 });
  });

  it('takes the translation states, picture use and label translations, nothing else', () => {
    const mine = post({ title: 'Нов заглавие', revision: 4 });
    const fresh = post({
      revision: 6,
      title: 'Стар',
      body_md: 'Друг текст',
      translations: { bg: 'source', en: 'complete' },
      own: ['bg', 'en'],
      images: [image(17, ['bg', 'en']), image(99, ['en'])],
      attachments: [attachment(101, { en: 'Decision' })],
    });
    const merged = withStates(mine, fresh);
    expect(merged.translations).toEqual({ bg: 'source', en: 'complete' });
    expect(merged.own).toEqual(['bg', 'en']);
    expect(merged.images.map((i) => [i.id, i.used_in])).toEqual([
      [16, []],
      [17, ['bg', 'en']],
    ]);
    expect(merged.attachments.map((a) => [a.id, a.label_i18n])).toEqual([
      [101, { en: 'Decision' }],
      [102, { en: 'Contract' }],
    ]);
    expect(merged).toMatchObject({ revision: 4, title: 'Нов заглавие', body_md: 'Текст' });
  });

  it('ignores a copy with another original language', () => {
    const mine = post();
    expect(withStates(mine, post({ source_lang: 'en', translations: { en: 'source' } }))).toBe(mine);
    expect(withStates(mine, post({ id: 8 }))).toBe(mine);
  });
});

describe('picture references', () => {
  it('lists the picture lines in order of first use', () => {
    expect(pictureRefs('![a](image:5)\n\nText\n\n  ![b](image:3)\t\n![c](image:5)')).toEqual([5, 3]);
  });

  it('ignores pictures in fences, inside text and in other forms', () => {
    const md = [
      '```',
      '![in a fence](image:1)',
      '```',
      'Text ![inline](image:2) more',
      '![zero](image:0)',
      '![long](image:12345678901)',
      '![x](/files/news/a/b.webp)',
      '```js',
      '![still in a fence](image:4)',
      '``` ',
      '![after](image:6)',
    ].join('\n');
    expect(pictureRefs(md)).toEqual([6]);
  });

  it('reads Windows line ends and an unclosed fence', () => {
    expect(pictureRefs('![a](image:8)\r\n```\r\n![b](image:9)')).toEqual([8]);
  });
});

describe('the picture description', () => {
  it('is one line without square brackets', () => {
    expect(cleanAlt('a [b]\nc')).toBe('a (b) c');
    expect(cleanAlt('  Сензор\t на\r\n  маса  ')).toBe('Сензор на маса');
    expect(cleanAlt(' \n ')).toBe('');
  });
});

describe('inserting a picture', () => {
  it('fills an empty text', () => {
    expect(insertPicture('', 0, 3, 'A')).toEqual({ md: '![A](image:3)\n', caret: 14 });
  });

  it('goes after the caret’s line, a block of its own', () => {
    const md = 'First line\nsecond line\n\nNext paragraph';
    const r = insertPicture(md, 3, 4, 'Сензор [нов]');
    expect(r.md).toBe('First line\n\n![Сензор (нов)](image:4)\n\nsecond line\n\nNext paragraph');
    expect(r.md.slice(0, r.caret)).toBe('First line\n\n![Сензор (нов)](image:4)\n\n');
    // At the end of a paragraph, the blank line that follows is kept once.
    expect(insertPicture(md, md.indexOf('second') + 2, 4, 'x').md).toBe('First line\nsecond line\n\n![x](image:4)\n\nNext paragraph');
  });

  it('goes after the fence when the caret is in one', () => {
    const md = 'Text\n\n```\ncode\n![not here](image:1)\n```\nAfter';
    for (const pos of [md.indexOf('```'), md.indexOf('code') + 2, md.lastIndexOf('```') + 1]) {
      expect(insertPicture(md, pos, 2, 'Pic').md).toBe('Text\n\n```\ncode\n![not here](image:1)\n```\n\n![Pic](image:2)\n\nAfter');
    }
    // A fence never closed runs to the end of the text.
    expect(insertPicture('```\ncode', 5, 2, 'P').md).toBe('```\ncode\n\n![P](image:2)\n');
  });

  it('never leaves more than one blank line around it', () => {
    expect(insertPicture('Hello\n\n\n', 8, 1, 'A')).toEqual({ md: 'Hello\n\n![A](image:1)\n', caret: 21 });
    expect(insertPicture('Hello\n\n\n', 0, 1, 'A').md).toBe('Hello\n\n![A](image:1)\n');
    expect(insertPicture('A\n\n  \n\nB', 2, 1, 'x').md).toBe('A\n\n![x](image:1)\n\nB');
    expect(insertPicture('Hello  \n \t', 2, 1, 'x').md).toBe('Hello\n\n![x](image:1)\n');
  });

  it('takes a caret outside the text as its start or end', () => {
    expect(insertPicture('One\n\nTwo', 99, 1, 'x').md).toBe('One\n\nTwo\n\n![x](image:1)\n');
    expect(insertPicture('One\n\nTwo', -5, 1, 'x').md).toBe('One\n\n![x](image:1)\n\nTwo');
  });

  it('gives a line the website shows as a picture', () => {
    const images = { '12': { path_base: '/files/news/a/pic', ext: 'webp', widths: [], width: 1200, height: 630 } };
    const r = insertPicture('Първи абзац\nвтори ред.\n\n```\nкод\n```', 15, 12, 'Термална камера');
    expect(pictureRefs(r.md)).toEqual([12]);
    const html = newsMarkdownToHtml(r.md, { images, lang: 'bg' });
    expect(html).toContain('<figure><img src="/files/news/a/pic.webp" alt="Термална камера" width="1200" height="630"');
    expect(html.indexOf('<p>Първи абзац')).toBeLessThan(html.indexOf('<figure>'));
    expect(html).toContain('<pre');
  });
});
