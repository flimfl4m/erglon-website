// Writes tests/fixtures/markdown.json from markdown-cases.mjs using the TypeScript renderer. Product cases get html;
// news cases get html (with their pictures and page language), text (newsText) and excerpt (newsExcerpt).
// Run: node --experimental-strip-types tests/fixtures/make-markdown.mjs
import { writeFileSync } from 'node:fs';
import { markdownToHtml, newsExcerpt, newsMarkdownToHtml, newsText } from '../../src/lib/markdown.ts';
import cases from './markdown-cases.mjs';

const out = cases.map((c) =>
  c.profile === 'news'
    ? {
        ...c,
        html: newsMarkdownToHtml(c.md, { images: c.images ?? {}, lang: c.lang ?? 'en' }),
        text: newsText(c.md),
        excerpt: newsExcerpt(c.md),
      }
    : { ...c, html: markdownToHtml(c.md, c.heading ? { heading: c.heading } : {}) },
);
writeFileSync(new URL('./markdown.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
const news = out.filter((c) => c.profile === 'news').length;
console.log(`${out.length} cases (${out.length - news} product, ${news} news)`);
