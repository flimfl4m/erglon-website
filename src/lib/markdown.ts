// Markdown-lite, the TypeScript half. private/lib/Markdown.php is the PHP half; both must
// produce byte-identical HTML for tests/fixtures/markdown.json. Two profiles share one inline core:
//   product (markdownToHtml): paragraphs (blank-line separated; single newlines become <br>), "## " headings,
//     "- " bullet lists; inline **bold** and [text](url).
//   news: the product blocks plus "### " headings, "1. " lists, ``` fences
//     (verbatim text) and picture lines ![alt](image:N) for the post's own pictures; inline **bold**, *em* and
//     [text](url), with site page links localised to the page language. newsText and newsExcerpt give its plain text.
// URLs must be https:, mailto:, tel: or site-relative. Links become tokens before emphasis runs, so a URL is never
// altered. Everything else is text: it is escaped, never interpreted.
// Character classes are spelled out in ASCII ([ \t], [^\n]) rather than \s, . or trim(), whose Unicode
// behaviour differs between JavaScript and PCRE: that keeps the two halves identical on any input.
// Node scripts import this file directly (type stripping), so it has no imports and only erasable syntax. Public
// pages use only the product profile: the top level holds declarations only, so the news code is tree-shaken away.

export interface MarkdownOptions {
  /** Level used for "## " headings (default 3: the page already has its h1 and section h2s). */
  heading?: 2 | 3 | 4;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

// The explicit ASCII classes (VT and FF included) match the PHP renderer byte for byte.
function safeUrl(u: string): boolean {
  // eslint-disable-next-line no-control-regex
  return /^(https:\/\/[^ \t\n\r\x0B\x0C]+|mailto:[^ \t\n\r\x0B\x0C]+|tel:[+0-9() .-]+|\/(?!\/)[^ \t\n\r\x0B\x0C]*)$/.test(u);
}

/** Product emphasis: **bold** only. */
function strong(s: string): string {
  return s.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
}

/** News emphasis: **bold**, then *em*. A space just inside a marker is not emphasis, so "5 * 3" stays text. */
function strongEm(s: string): string {
  return s
    .replace(/\*\*([^* \t\n](?:[^*\n]*?[^* \t\n])?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^* \t\n](?:[^*\n]*?[^* \t\n])?)\*/g, '<em>$1</em>');
}

function sameHref(url: string): string {
  return url;
}

// Escape; turn each link into a token "<N>" (no "<" survives escaping, so the input can't forge one); run emphasis
// with the tokens in place; restore them. A label gets emphasis on its own; a URL never does.
function inlineCore(text: string, emphasis: (s: string) => string, href: (url: string) => string): string {
  const tokens: string[] = [];
  // eslint-disable-next-line no-control-regex
  const out = esc(text).replace(/\[([^\]\n]+)\]\(([^) \t\n\r\x0B\x0C]+)\)/g, (whole, label: string, url: string) => {
    const raw = url.replace(/&amp;/g, '&');
    if (!safeUrl(raw)) return whole;
    const rel = raw.startsWith('https://') ? ' rel="noopener noreferrer"' : '';
    tokens.push(`<a href="${href(url)}"${rel}>${emphasis(label)}</a>`);
    return `<${tokens.length - 1}>`;
  });
  return emphasis(out).replace(/<([0-9]+)>/g, (all, n: string) => tokens[Number(n)] ?? all);
}

export function inline(text: string): string {
  return inlineCore(text, strong, sameHref);
}

export function markdownToHtml(md: string | null | undefined, opts: MarkdownOptions = {}): string {
  if (!md) return '';
  const h = opts.heading ?? 3;
  const lines = md.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[ \t]+$/, ''));
  const out: string[] = [];
  let para: string[] = [];
  let list: string[] = [];
  const flushPara = () => {
    if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    para = [];
  };
  const flushList = () => {
    if (list.length) out.push(`<ul>${list.map((li) => `<li>${inline(li)}</li>`).join('')}</ul>`);
    list = [];
  };
  for (const raw of lines) {
    const line = raw.replace(/^[ \t]+/, '');
    if (line === '') {
      flushPara();
      flushList();
      continue;
    }
    const heading = /^## +([^\n]+)$/.exec(line);
    if (heading) {
      flushPara();
      flushList();
      out.push(`<h${h}>${inline(heading[1].replace(/^[ \t]+|[ \t]+$/g, ''))}</h${h}>`);
      continue;
    }
    const bullet = /^- +([^\n]+)$/.exec(line);
    if (bullet) {
      flushPara();
      list.push(bullet[1].replace(/^[ \t]+|[ \t]+$/g, ''));
      continue;
    }
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return out.join('\n');
}

// ---- News profile --------------------------------------------------------------------------------------------

/** The site languages (src/lib/langs.ts LANGS; a unit test keeps them equal). */
export const NEWS_LANGS = ['en', 'fr', 'de', 'uk', 'it', 'es', 'bg'] as const;

/**
 * First path segments that localiseHref leaves alone: server folders, English-only routes and the old-address
 * stubs of src/content/redirects.json ('product' is left out: product pages exist in every language).
 */
export const NEWS_LINK_KEEP: readonly string[] = [
  'admin', 'api', 'assets', 'files', 'icons', 'og', 'private', 'uploads', 'x-template',
  'george-stantchev', 'styleguide', 'dev',
  'shop', 'cart', 'checkout', 'my-account', 'my-account-2', 'login', 'registration', 'lost-password',
  'product-category', 'interface', 'category', 'global-styles', 'sample-page', 'hello-world', 'post-01',
  'imaging-and-media-processors-from-artosyn-inc',
];

/** sizes of an uploaded in-text picture: the post column (.container--narrow) is 880px from 960px, ~92vw below. */
export const NEWS_IMG_SIZES = '(min-width: 960px) 880px, 92vw';

/** Longest derived excerpt, in code points, ellipsis included. */
export const EXCERPT_MAX = 220;

/**
 * A picture of the post being rendered. widths [] means one file at path_base.ext (seed pictures); otherwise the
 * files are path_base.<w>.ext (uploads). Maps of these are keyed by the picture id in decimal: String(id).
 */
export interface NewsImg {
  path_base: string;
  ext: string;
  widths: number[];
  width: number;
  height: number;
}

/**
 * The href a page in `lang` should use: a site page path ('/', '/about-us/', '/news/x/?q=1#y') gains the language
 * prefix. Files, root-only paths (NEWS_LINK_KEEP), paths that already have a language, paths that are not
 * lowercase and slash-terminated, external URLs, mailto and tel stay as they are. `href` is attribute-escaped.
 */
export function localiseHref(href: string, lang: string): string {
  const langs: readonly string[] = NEWS_LANGS;
  if (lang === 'en' || !langs.includes(lang)) return href;
  const m = /^(\/(?:[a-z0-9-]+\/)*)(?:[?#][^\n]*)?$/.exec(href);
  if (!m) return href;
  const first = m[1].split('/')[1];
  if (langs.includes(first) || NEWS_LINK_KEEP.includes(first)) return href;
  return `/${lang}${href}`;
}

/** A whole number of up to 9 digits, as a number or as a string of digits (a database row); anything else is 0. */
function toInt(v: unknown): number {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 && v <= 999999999 ? v : 0;
  return typeof v === 'string' && /^[0-9]{1,9}$/.test(v) ? Number(v) : 0;
}

/** The figure for one picture line, or '' when the entry is missing or not a safe news picture. */
function picture(alt: string, img: unknown): string {
  if (!img || typeof img !== 'object') return '';
  const { path_base: base, ext, widths, width, height } = img as Record<string, unknown>;
  if (typeof base !== 'string' || typeof ext !== 'string') return '';
  if (!/^\/(?:files|uploads)\/news\/[a-z0-9-]+\/[a-z0-9][a-z0-9._-]*$/.test(base) || !/^[a-z]{3,4}$/.test(ext)) return '';
  const w = toInt(width);
  const h = toInt(height);
  if (w <= 0 || h <= 0) return '';
  const files = [...new Set((Array.isArray(widths) ? widths : []).map(toInt).filter((x) => x > 0))].sort((a, b) => a - b);
  let attrs = `src="${esc(`${base}.${ext}`)}"`;
  if (files.length) {
    // The Catalog::img rule: the first file of at least 960 pixels, else the largest.
    const src = files.find((x) => x >= 960) ?? files[files.length - 1];
    const set = files.map((x) => `${base}.${x}.${ext} ${x}w`).join(', ');
    attrs = `src="${esc(`${base}.${src}.${ext}`)}" srcset="${esc(set)}" sizes="${NEWS_IMG_SIZES}"`;
  }
  return `<figure><img ${attrs} alt="${esc(alt)}" width="${w}" height="${h}" loading="lazy" decoding="async"></figure>`;
}

/**
 * A news body as HTML. `images` holds only the pictures of the post being rendered (a line naming any other id
 * renders nothing); `lang` is the page language for link localisation (default 'en': links unchanged).
 */
export function newsMarkdownToHtml(md: string | null | undefined, opts: { images?: Record<string, NewsImg>; lang?: string } = {}): string {
  if (!md) return '';
  const images = opts.images ?? {};
  const lang = opts.lang ?? 'en';
  const il = (text: string) => inlineCore(text, strongEm, (url) => localiseHref(url, lang));
  const out: string[] = [];
  let para: string[] = [];
  let items: string[] = [];
  let kind = '';
  let fence: string[] | null = null;
  const flushPara = () => {
    if (para.length) out.push(`<p>${para.map(il).join('<br>')}</p>`);
    para = [];
  };
  const flushList = () => {
    if (items.length) out.push(`<${kind}>${items.map((li) => `<li>${il(li)}</li>`).join('')}</${kind}>`);
    items = [];
    kind = '';
  };
  // A fence keeps its lines verbatim (escaped, never parsed) without the blank ones at either end.
  const flushFence = (lines: string[]) => {
    let a = 0;
    let b = lines.length;
    while (a < b && lines[a] === '') a++;
    while (b > a && lines[b - 1] === '') b--;
    if (a < b) out.push(`<pre tabindex="0">${esc(lines.slice(a, b).join('\n'))}</pre>`);
  };
  for (const l of md.replace(/\r\n?/g, '\n').split('\n')) {
    const raw = l.replace(/[ \t]+$/, '');
    const line = raw.replace(/^[ \t]+/, '');
    if (fence) {
      if (line === '```') {
        flushFence(fence);
        fence = null;
      } else {
        fence.push(raw);
      }
      continue;
    }
    if (line === '') {
      flushPara();
      flushList();
      continue;
    }
    if (/^```[^`]*$/.test(line)) {
      flushPara();
      flushList();
      fence = [];
      continue;
    }
    const heading = /^(#{2,3}) +([^\n]+)$/.exec(line);
    if (heading) {
      flushPara();
      flushList();
      const n = heading[1].length;
      out.push(`<h${n}>${il(heading[2].replace(/^[ \t]+|[ \t]+$/g, ''))}</h${n}>`);
      continue;
    }
    const pic = /^!\[([^\]\n]*)\]\(image:([1-9][0-9]{0,9})\)$/.exec(line);
    if (pic) {
      flushPara();
      flushList();
      const html = picture(pic[1], Object.prototype.hasOwnProperty.call(images, pic[2]) ? images[pic[2]] : null);
      if (html) out.push(html);
      continue;
    }
    // The number of an ordered item is ignored; an item never continues on the next line.
    const item = /^(?:(-)|[0-9]{1,9}\.) +([^\n]+)$/.exec(line);
    if (item) {
      flushPara();
      const k = item[1] ? 'ul' : 'ol';
      if (kind !== k) flushList();
      kind = k;
      items.push(item[2].replace(/^[ \t]+|[ \t]+$/g, ''));
      continue;
    }
    flushList();
    para.push(line);
  }
  if (fence) flushFence(fence);
  flushPara();
  flushList();
  return out.join('\n');
}

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', '#039': "'" };

/** The plain text of a news body (no pictures): block ends and line breaks become spaces, runs of space collapse. */
export function newsText(md: string | null | undefined): string {
  return (
    newsMarkdownToHtml(md)
      .replace(/<br>/g, ' ')
      .replace(/<\/(?:p|h2|h3|li|pre)>/g, ' ')
      .replace(/<[^>]*>/g, '')
      .replace(/&(amp|lt|gt|quot|#039);/g, (_, e: string) => ENTITIES[e])
      // eslint-disable-next-line no-control-regex
      .replace(/[ \t\n\r\x0B\x0C]+/g, ' ')
      .replace(/^ +| +$/g, '')
  );
}

/**
 * The excerpt derived from a news body (the import-news.mjs rule, counted in code points): the whole text when it
 * has at most `max` code points; otherwise cut at the last space within max - 1, without trailing space or
 * punctuation (, ; : - NBSP, narrow NBSP, en and em dashes), plus "…". Callers pass max >= 2.
 */
export function newsExcerpt(md: string | null | undefined, max: number = EXCERPT_MAX): string {
  const text = newsText(md);
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  const hard = chars.slice(0, max - 1).join('');
  let cut = hard;
  const i = cut.lastIndexOf(' ');
  if (i >= 1) cut = cut.slice(0, i);
  cut = cut.replace(/[ ,;:\u00a0\u202f\u2013\u2014-]+$/, '');
  return `${cut === '' ? hard : cut}\u2026`;
}
