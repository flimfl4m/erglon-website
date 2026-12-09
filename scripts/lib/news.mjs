// The news content files. content/news/<slug>.json is an original post: the recovered record
// (bodyHtml) plus what scripts/convert-news.mjs added (ids, publish time, body in news Markdown).
// content/news/<slug>.<lang>.json is a seed translation of it. scripts/convert-news.mjs and scripts/check-news.mjs
// read and write them through this file. Nothing runs on import.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LANGS } from '../../src/lib/langs.ts';
import { newsMarkdownToHtml } from '../../src/lib/markdown.ts';
import { fingerprint } from './fingerprint.mjs';
import { parseHtml } from './html.mjs';

export const ROOT = join(import.meta.dirname, '..', '..');
export const NEWS_DIR = join(ROOT, 'content/news');
export { LANGS };

/** An original: content/news/<slug>.json. */
export const ORIGINAL_RE = /^([a-z0-9-]+)\.json$/;
/** A translation of the original <slug>.json: content/news/<slug>.<lang>.json. */
export const TRANSLATION_RE = /^([a-z0-9-]+)\.(en|fr|de|uk|it|es|bg)\.json$/;

/** The keys of an original, in file order. imageAlt, imageW, imageH and description are there only when they apply. */
export const ORIGINAL_KEYS = [
  'id', 'slug', 'title', 'date', 'publishedAt', 'wpId', 'lang', 'official', 'image', 'imageAlt', 'imageW', 'imageH',
  'cover', 'pictures', 'excerpt', 'description', 'body', 'bodyHtml', 'attachments',
];
export const PICTURE_KEYS = ['id', 'src', 'width', 'height'];
export const ATTACHMENT_KEYS = ['id', 'label', 'href', 'bytes'];

/** The keys of a translation, in file order. description, coverAlt and attachments only when the original has them. */
export const TRANSLATION_KEYS = ['title', 'excerpt', 'description', 'coverAlt', 'body', 'attachments', 'origin', 'sourceHash', 'translatedAt'];
export const HASH_KEYS = ['title', 'excerpt', 'description', 'coverAlt', 'body', 'attachments'];

/** For each translated field, the field of the original it is translated from (and its sourceHash is taken of). */
export const SOURCE_FIELD = { title: 'title', excerpt: 'excerpt', description: 'description', coverAlt: 'imageAlt', body: 'body' };

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** `obj` with only the listed keys, in that order. A key whose value is undefined is left out. Not an object: as it is. */
export function canonical(obj, keys) {
  if (!isObject(obj)) return obj;
  const out = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

/** An original in file order, its pictures and attachments too. */
export function canonicalOriginal(o) {
  if (!isObject(o)) return o;
  const each = (list, keys) => (Array.isArray(list) ? list.map((x) => canonical(x, keys)) : list);
  return canonical({ ...o, pictures: each(o.pictures, PICTURE_KEYS), attachments: each(o.attachments, ATTACHMENT_KEYS) }, ORIGINAL_KEYS);
}

/** A translation in file order, its sourceHash too. Attachment ids need nothing: JSON keys that are numbers stay ascending. */
export function canonicalTranslation(t) {
  if (!isObject(t)) return t;
  return canonical({ ...t, sourceHash: canonical(t.sourceHash, HASH_KEYS) }, TRANSLATION_KEYS);
}

/** The text of a content file: two-space JSON and a final newline. */
export function jsonText(obj) {
  return `${JSON.stringify(obj, null, 2)}\n`;
}

/** One file: its text and its parsed object; data is null and error says why when it is not a JSON object. */
function readEntry(dir, file) {
  const text = readFileSync(join(dir, file), 'utf8');
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { file, text, data: null, error: e.message };
  }
  return isObject(data) ? { file, text, data, error: null } : { file, text, data: null, error: 'not a JSON object' };
}

/** The originals, by file name: [{ file, slug (the file's stem), text, data, error }]. */
export function readOriginals(dir = NEWS_DIR) {
  return readdirSync(dir)
    .filter((f) => ORIGINAL_RE.test(f))
    .sort()
    .map((f) => ({ slug: ORIGINAL_RE.exec(f)[1], ...readEntry(dir, f) }));
}

/** The translations, by file name: [{ file, slug, lang, text, data, error }]. */
export function readTranslations(dir = NEWS_DIR) {
  return readdirSync(dir)
    .filter((f) => TRANSLATION_RE.test(f))
    .sort()
    .map((f) => {
      const [, slug, lang] = TRANSLATION_RE.exec(f);
      return { slug, lang, ...readEntry(dir, f) };
    });
}

/**
 * The image map newsMarkdownToHtml takes for a post: its pictures by id (String(id)). A seed picture is one file at
 * its src, so path_base is the src without its extension and widths is [].
 */
export function pictureMap(pictures) {
  const map = {};
  for (const p of Array.isArray(pictures) ? pictures : []) {
    if (!isObject(p)) continue;
    const src = String(p.src ?? '');
    const m = /^(.+)\.([^./]+)$/.exec(src);
    map[String(p.id)] = { path_base: m ? m[1] : src, ext: m ? m[2] : '', widths: [], width: p.width, height: p.height };
  }
  return map;
}

const byName = ([a], [b]) => (a < b ? -1 : 1);

function norm(nodes, top) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text') {
      if (top && /^\n*$/.test(n.text)) continue;
      const prev = out.at(-1);
      if (prev?.type === 'text') prev.text += n.text;
      else out.push({ type: 'text', text: n.text });
      continue;
    }
    const attrs = { ...n.attrs };
    if (n.name === 'img') {
      for (const [name, value] of [['loading', 'lazy'], ['decoding', 'async']]) {
        if (name in attrs && attrs[name] !== value) throw new Error(`an <img> has ${name}="${attrs[name]}"`);
        delete attrs[name];
      }
    }
    out.push({ type: 'el', name: n.name, attrs: Object.fromEntries(Object.entries(attrs).sort(byName)), children: norm(n.children, false) });
  }
  return out;
}

/**
 * The tree the equivalence check compares: parsed with parseHtml (entities decoded), without the newlines between
 * top-level blocks, adjacent text merged, attributes sorted by name, and without loading="lazy" and
 * decoding="async", which the renderer adds to every picture. Any other value of those two throws.
 */
export function normTree(html) {
  return norm(parseHtml(html), true);
}

const clip = (s) => JSON.stringify(s.length > 70 ? `${s.slice(0, 70)}…` : s);
const show = (n) => (n.type === 'text' ? `text ${clip(n.text)}` : `<${n.name}>`);

/** Where two normalised trees first differ: '<path>: <what>', or '' when they are equal. */
function firstDifference(a, b, path) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    const here = `${path}/${i}`;
    if (!x || !y || x.type !== y.type || x.name !== y.name) return `${here}: ${x ? show(x) : 'nothing'} vs ${y ? show(y) : 'nothing'}`;
    if (x.type === 'text') {
      if (x.text === y.text) continue;
      let k = 0;
      while (x.text[k] === y.text[k]) k++;
      const from = Math.max(0, k - 20);
      return `${here}: text differs at character ${k}: ${clip(x.text.slice(from))} vs ${clip(y.text.slice(from))}`;
    }
    const ax = JSON.stringify(x.attrs);
    const ay = JSON.stringify(y.attrs);
    if (ax !== ay) return `${here} <${x.name}>: attributes ${ax} vs ${ay}`;
    const inner = firstDifference(x.children, y.children, `${here}<${x.name}>`);
    if (inner) return inner;
  }
  return '';
}

/**
 * Whether post.body, rendered as the site renders it (its own pictures, lang 'en'), gives the same tree as
 * post.bodyHtml, the recovered record. difference names the first place that differs, the recovered
 * side first, e.g. '/3<ul>/1<li>/0: text differs at character 12: "…" vs "…"'; it is '' when equal is true.
 */
export function bodyEquivalent(post) {
  try {
    const html = newsMarkdownToHtml(post.body, { images: pictureMap(post.pictures), lang: 'en' });
    const difference = firstDifference(normTree(post.bodyHtml), normTree(html), '');
    return { equal: difference === '', difference };
  } catch (e) {
    return { equal: false, difference: e.message };
  }
}

/**
 * The sourceHash a translation of `original` must carry: fingerprint() of the original's current title, excerpt,
 * description, imageAlt (as coverAlt) and body, and of each attachment label by attachment id, in file order. It has
 * only the fields the original has, and when `translation` is given, only those the translation has too. For text
 * the hash does not depend on the field name, so it equals Catalog::fingerprint of the same text.
 */
export function expectedHashes(original, translation = null) {
  const out = {};
  for (const [key, field] of Object.entries(SOURCE_FIELD)) {
    if (typeof original[field] !== 'string') continue;
    if (translation && translation[key] === undefined) continue;
    out[key] = fingerprint(key, original[field]);
  }
  const attachments = Array.isArray(original.attachments) ? original.attachments : [];
  if (attachments.length && (!translation || translation.attachments !== undefined)) {
    out.attachments = Object.fromEntries(attachments.map((a) => [String(a.id), fingerprint('label', a.label)]));
  }
  return out;
}
