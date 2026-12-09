// Inputs for tests/fixtures/markdown.json, which tests/unit/markdown.test.ts and tests/php/markdown_test.php both check.
// Cases without a profile use the product profile (heading: the "## " level). Cases with profile 'news' use the news
// profile with their pictures (images, keyed by picture id) and page language (lang, default 'en').
// Regenerate the JSON with: node --experimental-strip-types tests/fixtures/make-markdown.mjs
import { NEWS_LINK_KEEP } from '../../src/lib/markdown.ts';

// Picture maps in the shape the publisher passes: widths [] means one file at path_base.ext (seed pictures).
const IMG_SEED = { 7: { path_base: '/files/news/dostavka-na-senzori/safinansirano-ot-eu', ext: 'webp', widths: [], width: 1200, height: 628 } };
const IMG_UPLOAD = { 31: { path_base: '/uploads/news/23/0123456789abcdef', ext: 'webp', widths: [1600, 480, 960], width: 1600, height: 900 } };
const IMG_SMALL = { 32: { path_base: '/uploads/news/23/fedcba9876543210', ext: 'jpg', widths: [480, 700], width: 700, height: 400 } };
const IMG_LONG_ID = { 1234567890: { path_base: '/uploads/news/9/00000000000000aa', ext: 'webp', widths: [480], width: 480, height: 270 } };
// 40-45 and 47 render nothing; 46 has numbers as strings, as a database row may give them.
const IMG_BAD = {
  40: { path_base: 'javascript:alert(1)//', ext: 'webp', widths: [], width: 10, height: 10 },
  41: { path_base: '/files/news/x/a"b', ext: 'webp', widths: [], width: 10, height: 10 },
  42: { path_base: '/files/news/x/ok', ext: 'svg+xml', widths: [], width: 10, height: 10 },
  43: { path_base: '/files/news/x/ok', ext: 'webp', widths: [], width: 0, height: 10 },
  44: { path_base: '//evil.example/x/y', ext: 'webp', widths: [], width: 10, height: 10 },
  45: { path_base: '/files/news/x/ok', ext: 'webp', widths: [], width: 12.5, height: 10 },
  46: { path_base: '/files/news/x/ok', ext: 'webp', widths: ['480', 'x', -5, 960.5], width: '640', height: '360' },
  47: { path_base: '/files/news/x/../ok', ext: 'webp', widths: [], width: 10, height: 10 },
};

export default [
  { name: 'empty', md: '' },
  { name: 'paragraph', md: 'A thermal core for OEM integration.' },
  { name: 'two paragraphs', md: 'First paragraph.\n\nSecond paragraph.' },
  { name: 'line break', md: 'Line one\nLine two' },
  { name: 'heading', md: '## Applications\nUAV payloads and C-UAS.' },
  { name: 'heading level 2', md: '## Overview\n\nText.', heading: 2 },
  { name: 'heading level 4', md: '## Overview', heading: 4 },
  { name: 'bullets', md: '- 640×512 resolution\n- 12 µm pixel pitch\n- <20 mK NETD' },
  { name: 'list then paragraph', md: '- one\n- two\nAfter the list.' },
  { name: 'paragraph then list', md: 'Before the list.\n- one\n- two' },
  { name: 'bold', md: 'This is **very** important and **this too**.' },
  { name: 'https link', md: 'See [the datasheet](https://example.com/a.pdf).' },
  { name: 'relative link', md: 'Read [the note](/oled-microdisplays/) first.' },
  { name: 'mailto and tel', md: '[Email](mailto:info@erglon.com) or [call](tel:+359898612354).' },
  { name: 'javascript link stays text', md: '[click](javascript:alert(1))' },
  { name: 'protocol-relative stays text', md: '[x](//evil.example/)' },
  { name: 'http stays text', md: '[x](http://example.com/)' },
  { name: 'html escaped', md: '<script>alert("x")</script> & <b>bold</b>' },
  { name: 'quotes escaped', md: 'It\'s "quoted".' },
  { name: 'ampersand in url', md: '[q](https://example.com/?a=1&b=2)' },
  { name: 'quote in url', md: '[q](https://example.com/"onmouseover="x)' },
  { name: 'crlf', md: 'One\r\nTwo\r\n\r\nThree\rFour' },
  { name: 'trailing whitespace', md: 'Text  \t\n\n## Head  \n- item \t' },
  { name: 'indented lines', md: '   Indented\n\t- tab bullet\n  ## spaced heading' },
  { name: 'h3 is text', md: '### Not a heading\n# Not either' },
  { name: 'hash without space', md: '##Tight' },
  { name: 'dash without space', md: '-item\n--double' },
  { name: 'empty heading and bullet', md: '## \n- ' },
  { name: 'many blank lines', md: '\n\n\nA\n\n\n\nB\n\n' },
  { name: 'bold with star inside', md: '**a*b** and **unclosed' },
  { name: 'bold across lines', md: '**start\nend**' },
  { name: 'label with bracket', md: '[a [b] c](https://example.com/)' },
  { name: 'space in url', md: '[x](https://example.com/a b)' },
  { name: 'tel with spaces is text', md: '[call](tel:+359 898 612 354)' },
  { name: 'bold link', md: '**[bold link](https://example.com/)**' },
  { name: 'link with bold label', md: '[**b**](/products/)' },
  { name: 'cyrillic', md: '## Термални ядра\nПроизводител на **оптоелектроника** — [повече](/bg/products/).' },
  { name: 'ukrainian', md: '- Інтеграція ґрунтується на їхніх даних\n- Єдиний модуль' },
  { name: 'byte 0x85 in url', md: '[Ņ](https://example.com/Ņ)' },
  { name: 'nbsp and line separator', md: '## Not heading\n## Head tail\n - nbsp bullet\n- item ' },
  { name: 'bom and nel', md: '﻿## After BOM\nA\u0085B' },
  { name: 'emoji', md: '- 🔥 heat\n\n**🎯** lock' },
  { name: 'nested bullets flatten', md: '- a\n  - b\n    - c' },
  { name: 'unicode spaces in url', md: '[x](https://example.com/a b)' },
  { name: 'dollar signs', md: '**$1** costs [$&](/x$1/)' },
  // Links become tokens before emphasis: a URL is never altered and tags nest properly.
  { name: 'product: link url with stars', md: '[a](/x**b**)' },
  { name: 'product: bold across link boundary', md: '**a [b** c](/x/) d**' },
  { name: 'product: em markers stay text', md: 'a *b* c' },

  // News profile: blocks.
  { name: 'news: empty', profile: 'news', md: '' },
  { name: 'news: h2 and h3', profile: 'news', md: '## Section\n### Sub\nText.' },
  { name: 'news: h4 and h1 are text', profile: 'news', md: '#### Four\n# One\n##Tight' },
  { name: 'news: paragraph line break', profile: 'news', md: 'Line one\nLine two\n\nNext' },
  { name: 'news: ordered list', profile: 'news', md: '1. one\n2. two\n10. ten' },
  { name: 'news: ordered number ignored', profile: 'news', md: '3. three\n7. seven' },
  { name: 'news: ul then ol', profile: 'news', md: '- a\n- b\n1. c\n2. d\n- e' },
  { name: 'news: list then paragraph', profile: 'news', md: '1. one\nAfter.' },
  { name: 'news: number without space is text', profile: 'news', md: '1.5 million\n2.\n3) three' },
  // Inline.
  { name: 'news: em and strong', profile: 'news', md: 'A *quiet* and **loud** and ***both*** word.' },
  { name: 'news: em inside strong label', profile: 'news', md: '**Bold with *em* inside**' },
  { name: 'news: lone star', profile: 'news', md: '5 * 3 = 15 and 2 * 2' },
  { name: 'news: unclosed em', profile: 'news', md: '*open only' },
  { name: 'news: link with em label', profile: 'news', md: '[*erglon.com*](/)*.*' },
  { name: 'news: em around link', profile: 'news', md: '*“Quote in[ AmCham](https://amcham.bg/events/x/) here.”*' },
  { name: 'news: strong around link', profile: 'news', md: '**Contact us via our [contact page.](/contact-us/)**' },
  { name: 'news: link with strong label', profile: 'news', md: '- [**Техническа спецификация**](/files/news/softuerni-produkti/technical-specification.pdf)' },
  { name: 'news: stars inside url untouched', profile: 'news', md: '[a](/x**b**/) and [c](/y*d*/)' },
  { name: 'news: link inside parentheses', profile: 'news', md: '**Erglon** ([erglon.com](/)) е' },
  { name: 'news: unsafe links stay text', profile: 'news', md: '[a](javascript:alert(1)) [b](//evil.example/) [c](http://x.example/) [d](data:text/html,x)' },
  { name: 'news: mailto tel https', profile: 'news', md: '[m](mailto:info@erglon.com) [t](tel:+359898612354) [h](https://example.com/?a=1&b=2)' },
  { name: 'news: html escaped', profile: 'news', md: '<script>alert("x")</script> & <b>it\'s</b>' },
  { name: 'news: token lookalike', profile: 'news', md: 'a <0> b [x](/y/) <1> c' },
  // Fences.
  { name: 'news: fence', profile: 'news', md: 'Before\n```\n  indented <b> & "q"\n[ Classification ] ---> x\n**not bold**\n```\nAfter' },
  { name: 'news: fence info string ignored', profile: 'news', md: '```text\nA → B\n```' },
  { name: 'news: fence blank edges dropped', profile: 'news', md: '```\n\n\nx\n\n```' },
  { name: 'news: empty fence', profile: 'news', md: '```\n```\nText' },
  { name: 'news: unclosed fence runs to end', profile: 'news', md: '```\nline 1\n\nline 3' },
  { name: 'news: fence close indented', profile: 'news', md: '```\na\n   ```\nb' },
  { name: 'news: fence trailing spaces trimmed', profile: 'news', md: '```\na   \n b\t\n```' },
  { name: 'news: backticks in text', profile: 'news', md: 'Use ``` inline ``` here' },
  // Pictures.
  { name: 'news: picture seed', profile: 'news', md: 'Text\n![EU emblem „x“](image:7)\nMore', images: IMG_SEED },
  { name: 'news: picture upload srcset', profile: 'news', md: '![Alt & "q"](image:31)', images: IMG_UPLOAD },
  { name: 'news: picture small widths', profile: 'news', md: '![a](image:32)', images: IMG_SMALL },
  { name: 'news: picture empty alt', profile: 'news', md: '![](image:7)', images: IMG_SEED },
  { name: 'news: unknown picture dropped', profile: 'news', md: 'A\n\n![x](image:8)\n\nB', images: IMG_SEED },
  { name: 'news: no images map', profile: 'news', md: '![x](image:7)' },
  { name: 'news: picture syntax inside text', profile: 'news', md: 'see ![x](image:7) here', images: IMG_SEED },
  { name: 'news: picture other targets are text', profile: 'news', md: '![x](/files/a.webp)\n![x](image:07)\n![x](image:0)', images: IMG_SEED },
  {
    name: 'news: bad picture entries dropped',
    profile: 'news',
    md: '![a](image:40)\n![b](image:41)\n![c](image:42)\n![d](image:43)\n![e](image:44)\n![f](image:45)',
    images: IMG_BAD,
  },
  { name: 'news: picture string numbers', profile: 'news', md: '![g](image:46)\n![h](image:47)', images: IMG_BAD },
  // Emphasis next to links and words.
  { name: 'news: bold across link boundary', profile: 'news', md: '**a [b** c](/x/) d**' },
  { name: 'news: star inside url and label', profile: 'news', md: '[*a](/x*/) and *[b*](/y/)' },
  { name: 'news: strong em adjacent', profile: 'news', md: '**a***b*' },
  { name: 'news: intraword', profile: 'news', md: 'a**b**c and 2*3*4' },
  // Link localisation.
  { name: 'news: localise bg', profile: 'news', lang: 'bg', md: '[a](/) [b](/about-us/) [c](/products/#thermal-cores) [d](/?q=1) [e](/news/x-y/)' },
  {
    name: 'news: localise keeps',
    profile: 'news',
    lang: 'de',
    md: '[f](/files/news/x/a.pdf) [u](/uploads/news/1/a.pdf) [s](/assets/x.css) [g](/george-stantchev/) [l](/bg/news/) [x](/robots.txt) [y](/About-Us/) [z](/contact-us) [w](https://erglon.com/) [m](mailto:a@b.c)',
  },
  { name: 'news: localise en unchanged', profile: 'news', lang: 'en', md: '[b](/about-us/)' },
  { name: 'news: localise unknown lang unchanged', profile: 'news', lang: 'xx', md: '[b](/about-us/)' },
  // Every NEWS_LINK_KEEP entry in order; markdown_test.php reads the list back to compare it with the PHP constant.
  { name: 'news: localise keep list', profile: 'news', lang: 'uk', md: NEWS_LINK_KEEP.map((k) => `[${k}](/${k}/)`).join(' ') },
  // Text.
  { name: 'news: crlf and tabs', profile: 'news', md: '## Head\t\r\n\t- tab item\r\n\r\n  1. spaced' },
  { name: 'news: emoji and cyrillic', profile: 'news', md: '### 👁️ Why?\n- 📅 **Dates:** October 7–8, 2026\n\nНАТО и „Ерглон“ ЕООД' },
  { name: 'news: nbsp kept', profile: 'news', md: 'a\u00a0b\u202f:' },
  // Excerpts (every news case also checks its text and excerpt).
  { name: 'news: excerpt long', profile: 'news', md: '**Lead.** ' + 'Сензорът измерва топлина в реално време. '.repeat(8) },
  { name: 'news: excerpt trailing punct', profile: 'news', md: 'x'.repeat(200) + ' abc, — ' + 'y'.repeat(40) },
  { name: 'news: excerpt no spaces', profile: 'news', md: 'z'.repeat(300) },

  // More news edges.
  { name: 'news: picture closes a list', profile: 'news', md: '- a\n![x](image:7)\n- b', images: IMG_SEED },
  { name: 'news: heading closes a paragraph and a list', profile: 'news', md: 'p\n## H\n- a\n### I\nq' },
  { name: 'news: ordered number of nine digits', profile: 'news', md: '123456789. nine\n1234567890. ten' },
  { name: 'news: picture ten digit id', profile: 'news', md: '![a](image:1234567890)\n![b](image:12345678901)', images: IMG_LONG_ID },
  { name: 'news: localise language prefixes kept', profile: 'news', lang: 'it', md: '[a](/en/) [b](/fr/news/) [c](/it/) [d](/bg/x-y/?q=1)' },
  { name: 'news: localise escaped query', profile: 'news', lang: 'fr', md: '[a](/products/?q=a&b=c#x) [b](/news/?a=1&amp;b=2)' },
  { name: 'news: dollar and backslash are literal', profile: 'news', md: '**$1** *$&* \\*x\\* [$1](/x$1/)' },
  { name: 'news: fence keeps inner tabs', profile: 'news', md: '```\n\tx\ty\n  z\n```' },
  { name: 'news: lone cr', profile: 'news', md: 'a\rb\r\r- c\r1. d' },
  { name: 'news: excerpt exactly max', profile: 'news', md: 'a'.repeat(220) },
  { name: 'news: excerpt counts code points', profile: 'news', md: '\u{1f525}'.repeat(230) },
];
