// The rules of scripts/check-news.mjs: the news originals content/news/<slug>.json
// (O1-O12) and their seed translations content/news/<slug>.<lang>.json (T1-T16), the patterns the facts rules
// compare, the parser of the news glossary, the stamp and the command line. Every function is pure: it takes
// parsed files and returns problems, each starting with its rule id ("T9: body: ..."). scripts/check-news.mjs reads
// and writes the files; tests/unit/check-news.test.ts runs the rules on posts made in memory. Nothing runs on import.
import { newsExcerpt, newsMarkdownToHtml, newsText } from '../../src/lib/markdown.ts';
import { POST_SLUG_RE } from '../../src/lib/slug.ts';
import { parseHtml } from './html.mjs';
import {
  ATTACHMENT_KEYS, HASH_KEYS, LANGS, ORIGINAL_KEYS, ORIGINAL_RE, PICTURE_KEYS, SOURCE_FIELD, TRANSLATION_KEYS, TRANSLATION_RE,
  bodyEquivalent, canonicalOriginal, canonicalTranslation, expectedHashes, jsonText, pictureMap,
} from './news.mjs';

// The test reaches the file helpers through this module.
export { canonicalOriginal, canonicalTranslation, expectedHashes, jsonText, pictureMap };

// ---------- patterns, used on both sides of a comparison ----------

/** Figures: digit strings. Separators may change ("10 000" and "10,000" give the same set); digits may not. */
export const FIG = /[0-9]+/g;
/**
 * Codes: capitals, digits and . / _ - with at least one capital and one digit (BG16RFOP002-1.005-0264-C01, 3D, SD410).
 * A code ends at any letter, not only an ASCII one, so the German "3D-Wärmebild…" still gives "3D", not "3D-W".
 */
export const CODE = /(?<![\p{L}\p{N}])(?=[A-Z0-9./_-]*[A-Z])(?=[A-Z0-9./_-]*[0-9])[A-Z0-9](?:[A-Z0-9./_-]*[A-Z0-9])?(?![\p{L}\p{N}])/gu;
export const DATE = /(?<![0-9])(?:[0-9]{1,2}\.[0-9]{1,2}\.[0-9]{4}|[0-9]{1,2}\/[0-9]{1,2}\/[0-9]{4}|[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}:[0-9]{2})(?![0-9])/g;
/** Amounts with their currency. The spaces may be U+00A0 or U+202F; facts() turns them into plain spaces. */
export const AMOUNT = /(?<![0-9])[0-9]{1,3}(?:[ \u{a0}\u{202f}][0-9]{3})*(?:[.,][0-9]{1,2})?[ \u{a0}\u{202f}]?(?:лв\.|BGN|EUR|€)/gu;
export const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
/** Web addresses in the text; facts() drops trailing punctuation. Hrefs are compared by T7. */
export const URL = /https?:\/\/[^\s<>"]+/g;
export const FACT_KINDS = ['FIG', 'CODE', 'DATE', 'AMOUNT', 'EMAIL', 'URL'];

// Cyrillic capitals that look like Latin ones (А В Е К М Н О Р С Т У Х Ѕ І Ј). Three job adverts write "RZ / A2М" with a
// Cyrillic М, which a translation copies with a Latin M. Next to a Latin capital or a digit such a letter is read as
// its Latin twin before codes are taken, on both sides.
const LOOKALIKE = {
  '\u{410}': 'A', '\u{412}': 'B', '\u{415}': 'E', '\u{41a}': 'K', '\u{41c}': 'M', '\u{41d}': 'H', '\u{41e}': 'O', '\u{420}': 'P',
  '\u{421}': 'C', '\u{422}': 'T', '\u{423}': 'Y', '\u{425}': 'X', '\u{405}': 'S', '\u{406}': 'I', '\u{408}': 'J',
};
const LOOKALIKE_SET = '[\u{405}\u{406}\u{408}\u{410}\u{412}\u{415}\u{41a}\u{41c}\u{41d}\u{41e}\u{420}-\u{423}\u{425}]';
const LOOKALIKE_RE = new RegExp(`(?<=[A-Z0-9])${LOOKALIKE_SET}|${LOOKALIKE_SET}(?=[A-Z0-9])`, 'gu');

/** `s` with each Cyrillic look-alike capital that touches a Latin capital or a digit replaced by its Latin twin. */
export function foldCodes(s) {
  return String(s ?? '').replace(LOOKALIKE_RE, (c) => LOOKALIKE[c]);
}

/** The facts of a text: one set per pattern. */
export function facts(text) {
  const s = String(text ?? '');
  const all = (re, from = s) => from.match(re) ?? [];
  return {
    FIG: new Set(all(FIG)),
    CODE: new Set(all(CODE, foldCodes(s))),
    DATE: new Set(all(DATE)),
    AMOUNT: new Set(all(AMOUNT).map((a) => a.replace(/[\u{a0}\u{202f}]/gu, ' '))),
    EMAIL: new Set(all(EMAIL)),
    URL: new Set(all(URL).map((u) => u.replace(/[.,;:!?)]+$/, ''))),
  };
}

const termPatterns = new Map();
/** A kept term as a pattern: case-sensitive, with no ASCII letter or digit right before or after it. */
function termRe(term) {
  let re = termPatterns.get(term);
  if (!re) {
    re = new RegExp(`(?<![A-Za-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`, 'g');
    termPatterns.set(term, re);
  }
  return re;
}

/** Whether `text` holds `term` the way rule T10 counts it. */
export function hasTerm(text, term) {
  return String(text).search(termRe(term)) !== -1;
}

const longestFirst = new WeakMap();
/**
 * Whether a value is made only of terms: without its URLs, e-mail addresses, amounts, kept terms (longest
 * first), codes and numbers, no run of three letters is left. Such a value may stay as it is in a translation (T13).
 */
export function termsOnly(value, kept = []) {
  let sorted = longestFirst.get(kept);
  if (!sorted) {
    sorted = [...kept].sort((a, b) => b.length - a.length);
    longestFirst.set(kept, sorted);
  }
  let s = String(value ?? '').replace(URL, ' ').replace(EMAIL, ' ').replace(AMOUNT, ' ');
  for (const term of sorted) s = s.replace(termRe(term), ' ');
  s = foldCodes(s).replace(CODE, ' ').replace(/[+]?[0-9][0-9\s().,:/×x-]*/g, ' ');
  return !/\p{L}{3,}/u.test(s);
}

/** A news body without its ``` fences: the lines outside them, as the renderer finds fences (fence lines dropped). */
export function withoutFences(md) {
  const out = [];
  let fence = false;
  for (const l of String(md ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = l.replace(/^[ \t]+|[ \t]+$/g, '');
    if (fence) {
      if (line === '```') fence = false;
    } else if (/^```[^`]*$/.test(line)) {
      fence = true;
    } else {
      out.push(l);
    }
  }
  return out.join('\n');
}

// ---------- bodies as the rules see them ----------

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isWhole = (v) => Number.isInteger(v) && v > 0;
const chars = (s) => Array.from(s).length;
const show = (s, max = 50) => JSON.stringify(chars(s) > max ? `${Array.from(s).slice(0, max).join('')}…` : s);
const quoteAll = (items) => items.map((x) => JSON.stringify(x)).join(', ');
const squash = (s) => s.replace(/\s+/g, ' ').trim();
// eslint-disable-next-line no-control-regex
const EDGE = /^[ \t\n\0\x0B]|[ \t\n\0\x0B]$/;
/** A string as the content files keep it: not empty, no CR, nothing of PHP's trim set at either end. */
const clean = (v) => typeof v === 'string' && v !== '' && !v.includes('\r') && !EDGE.test(v);
const pictureList = (o) => (Array.isArray(o.pictures) ? o.pictures.filter(isObject) : []);
const attachmentList = (o) => (Array.isArray(o.attachments) ? o.attachments.filter(isObject) : []);
const byId = (posts) => [...posts].sort((a, b) => a.id - b.id);
const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const validDate = (iso, prefix) => {
  const d = new Date(iso);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(prefix);
};
/** A real day written YYYY-MM-DD. */
const realDay = (s) => typeof s === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s) && validDate(`${s}T00:00:00Z`, s);

/** The text of a node, with <br> as a line break. */
function plain(n) {
  if (n.type === 'text') return n.text;
  if (n.name === 'br') return '\n';
  return n.children.map(plain).join('');
}

function descendants(n, name, out = []) {
  for (const c of n.children) {
    if (c.type !== 'el') continue;
    if (c.name === name) out.push(c);
    descendants(c, name, out);
  }
  return out;
}

const count = (n, name) => descendants(n, name).length;
const hrefs = (n) => descendants(n, 'a').map((a) => a.attrs.href ?? '').sort();
const links = (n) => descendants(n, 'a').map((a) => ({ href: a.attrs.href ?? '', text: plain(a) }));

/** One top-level block: its T7 model, its text (T9-T11), its units (T13) and its links (T8). */
function block(n, ids) {
  const tag = n.name;
  if (tag === 'figure') {
    const img = descendants(n, 'img')[0];
    const alt = img?.attrs.alt ?? '';
    const src = img?.attrs.src ?? '';
    return { tag, model: ['figure', ids.has(src) ? ids.get(src) : src, alt === ''], text: alt, units: [alt], links: [] };
  }
  if (tag === 'pre') {
    const text = plain(n);
    return { tag, model: ['pre', text], text, units: [], links: [] };
  }
  if (tag === 'ul' || tag === 'ol') {
    const items = n.children.filter((c) => c.type === 'el' && c.name === 'li');
    const units = items.map(plain);
    return { tag, model: [tag, items.map((li) => [count(li, 'strong'), count(li, 'em'), hrefs(li)])], text: units.join('\n'), units, links: items.flatMap(links) };
  }
  const text = plain(n);
  return { tag, model: [tag, count(n, 'br'), count(n, 'strong'), count(n, 'em'), hrefs(n)], text, units: [text], links: links(n) };
}

const blockCache = new Map();
/**
 * A body's top-level blocks, rendered the way the site renders the post: its own pictures, lang 'en' (so hrefs stay as
 * written). A figure's model holds the picture id. The result is shared: callers must not change it.
 */
export function bodyBlocks(md, pictures) {
  const key = `${JSON.stringify(pictures ?? null)}\n${md}`;
  const hit = blockCache.get(key);
  if (hit) return hit;
  if (blockCache.size > 500) blockCache.clear();
  const ids = new Map((Array.isArray(pictures) ? pictures : []).filter(isObject).map((p) => [p.src, p.id]));
  const html = typeof md === 'string' ? newsMarkdownToHtml(md, { images: pictureMap(pictures), lang: 'en' }) : '';
  const blocks = parseHtml(html).filter((n) => n.type === 'el').map((n) => block(n, ids));
  blockCache.set(key, blocks);
  return blocks;
}

/** The text the facts rules read from a body: every block's text and every picture's alt, one block per line. */
export function bodyText(md, pictures, { fences = true } = {}) {
  return bodyBlocks(md, pictures)
    .filter((b) => fences || b.tag !== 'pre')
    .map((b) => b.text)
    .join('\n');
}

// ---------- the originals ----------

/** The admin's limits for an original (NewsInput), in characters; a seed post must fit them to be saved again. */
export const ORIGINAL_LIMITS = { title: 190, excerpt: 220, description: 200, imageAlt: 300, label: 190, body: 60000 };

/** O1: the file is <slug>.json, its slug is the file's stem and a valid post slug. */
export function o1(entry) {
  const p = [];
  if (!ORIGINAL_RE.test(entry.file)) p.push(`O1: the file name ${entry.file} is not <slug>.json`);
  const o = entry.data;
  if (!isObject(o)) return p;
  const stem = entry.file.replace(/\.json$/, '');
  if (o.slug !== stem) p.push(`O1: slug ${JSON.stringify(o.slug)} is not the file's stem "${stem}"`);
  if (typeof o.slug !== 'string' || !POST_SLUG_RE.test(o.slug)) p.push(`O1: slug ${JSON.stringify(o.slug)} is not a post slug (${POST_SLUG_RE})`);
  return p;
}

/** O2: only the keys of an original, in order, and the bytes of the canonical form. */
export function o2(entry) {
  const o = entry.data;
  if (!isObject(o)) return [`O2: ${entry.error ?? 'the file is not a JSON object'}`];
  const unknown = Object.keys(o).filter((k) => !ORIGINAL_KEYS.includes(k));
  if (unknown.length) return [`O2: unknown key(s) ${unknown.join(', ')}`];
  const order = ORIGINAL_KEYS.filter((k) => k in o);
  if (Object.keys(o).join() !== order.join()) return [`O2: the keys must be in the order ${order.join(', ')}`];
  if (entry.text !== jsonText(canonicalOriginal(o))) return ['O2: the file is not in canonical form (two-space JSON, keys in order, a final newline)'];
  return [];
}

/** O3 (all posts): ids 1..N; (publishedAt, wpId) order is id order; wpId values are positive and unique. */
export function o3(posts) {
  const p = [];
  const ids = posts.map((o) => o.id);
  const missing = posts.map((_, i) => i + 1).filter((id) => !ids.includes(id));
  const wrong = ids.filter((id, i) => !(Number.isInteger(id) && id >= 1 && id <= posts.length) || ids.indexOf(id) !== i);
  if (missing.length || wrong.length) {
    const what = [missing.length ? `missing ${missing.join(', ')}` : '', wrong.length ? `wrong or twice ${quoteAll(wrong)}` : ''];
    p.push(`O3: the post ids must be 1..${posts.length}: ${what.filter(Boolean).join('; ')}`);
  }
  const owner = new Map();
  for (const o of posts) {
    if (!isWhole(o.wpId)) p.push(`O3: ${o.slug}: wpId ${JSON.stringify(o.wpId)} is not a positive integer`);
    else if (owner.has(o.wpId)) p.push(`O3: ${o.slug}: wpId ${o.wpId} is also the wpId of ${owner.get(o.wpId)}`);
    else owner.set(o.wpId, o.slug);
  }
  if (!p.length) {
    const inTime = [...posts].sort((a, b) => (a.publishedAt < b.publishedAt ? -1 : a.publishedAt > b.publishedAt ? 1 : a.wpId - b.wpId));
    const i = byId(posts).findIndex((o, k) => o !== inTime[k]);
    if (i !== -1) p.push(`O3: post ${i + 1} is ${byId(posts)[i].slug}, but by (publishedAt, wpId) it is ${inTime[i].slug}`);
  }
  return p;
}

/** O4: publishedAt is a UTC instant written YYYY-MM-DDTHH:MM:SSZ, and date is its day. */
export function o4(o) {
  const at = o.publishedAt;
  if (typeof at !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/.test(at) || !validDate(at, at.slice(0, 19))) {
    return [`O4: publishedAt ${JSON.stringify(at)} is not an instant written YYYY-MM-DDTHH:MM:SSZ`];
  }
  return o.date === at.slice(0, 10) ? [] : [`O4: date ${JSON.stringify(o.date)} is not the day of publishedAt (${at.slice(0, 10)})`];
}

/** O5: a known language, a boolean official, and clean title, excerpt and description. */
export function o5(o) {
  const p = [];
  if (!LANGS.includes(o.lang)) p.push(`O5: lang ${JSON.stringify(o.lang)} is not one of ${LANGS.join(', ')}`);
  if (typeof o.official !== 'boolean') p.push(`O5: official must be true or false, not ${JSON.stringify(o.official)}`);
  for (const k of ['title', 'excerpt', 'description']) {
    if (k === 'description' && o.description === undefined) continue;
    if (!clean(o[k])) p.push(`O5: ${k} must be text, not empty, without CR or a space or line break at either end`);
  }
  return p;
}

/** O6 (one post): its pictures are { id, src, width, height }, under its own folder, unique, and on disk. */
export function o6(o, ctx = {}) {
  if (!Array.isArray(o.pictures)) return ['O6: pictures must be a list'];
  const p = [];
  const srcRe = new RegExp(`^/files/news/${escRe(o.slug)}/[a-z0-9][a-z0-9._-]*\\.[a-z]{3,4}$`);
  const seen = new Set();
  o.pictures.forEach((pic, i) => {
    const at = `picture ${i + 1}`;
    if (!isObject(pic) || Object.keys(pic).sort().join() !== [...PICTURE_KEYS].sort().join()) {
      p.push(`O6: ${at} must be exactly { ${PICTURE_KEYS.join(', ')} }`);
      return;
    }
    if (!isWhole(pic.id)) p.push(`O6: ${at}: id ${JSON.stringify(pic.id)} is not a positive integer`);
    if (typeof pic.src !== 'string' || !srcRe.test(pic.src)) {
      p.push(`O6: ${at}: src ${JSON.stringify(pic.src)} is not /files/news/${o.slug}/<lowercase name>.<ext>`);
    } else {
      if (seen.has(pic.src)) p.push(`O6: ${at}: src ${pic.src} is used twice`);
      seen.add(pic.src);
      if (ctx.files && !ctx.files.has(pic.src)) p.push(`O6: ${at}: public${pic.src} does not exist`);
    }
    if (!isWhole(pic.width) || !isWhole(pic.height)) p.push(`O6: ${at}: width and height must be positive integers`);
  });
  return p;
}

/** O6 (all posts): in post id order the picture ids run 1..P without a gap. */
export function o6Ids(posts) {
  const ids = byId(posts).flatMap((o) => pictureList(o).map((x) => x.id));
  const i = ids.findIndex((id, k) => id !== k + 1);
  return i === -1 ? [] : [`O6: in post id order the picture ids must run 1..${ids.length} without a gap; picture ${i + 1} has id ${JSON.stringify(ids[i])}`];
}

/** O7: the cover is the first picture, the one image, imageW and imageH name; no image means no cover. */
export function o7(o) {
  const p = [];
  if (o.image === null) {
    if (o.cover !== null) p.push('O7: cover must be null: the post has no image');
    for (const k of ['imageAlt', 'imageW', 'imageH']) if (k in o) p.push(`O7: ${k} must not be there: the post has no image`);
    return p;
  }
  if (typeof o.image !== 'string') return ['O7: image must be the cover picture\'s src or null'];
  const first = pictureList(o)[0];
  if (!first || o.cover !== first.id) p.push(`O7: cover ${JSON.stringify(o.cover)} must be the first picture's id`);
  if (!first || first.src !== o.image) p.push(`O7: the first picture's src must be image (${o.image})`);
  if (!first || first.width !== o.imageW || first.height !== o.imageH) p.push('O7: the first picture must have the width imageW and the height imageH');
  if (!clean(o.imageAlt)) p.push('O7: imageAlt must be text, not empty, without CR or a space or line break at either end');
  return p;
}

const PICTURE_LINE = /^!\[[^\]\n]*\]\(image:([1-9][0-9]{0,9})\)$/;

/** O8: a clean body that shows every picture but the cover once, in pictures order. */
export function o8(o) {
  if (!clean(o.body)) return ['O8: body must be text, not empty, without CR or a space or line break at either end'];
  const p = [];
  const pictures = pictureList(o);
  const want = pictures.map((x) => x.id).filter((id) => id !== o.cover);
  const shown = bodyBlocks(o.body, o.pictures).filter((b) => b.tag === 'figure').map((b) => b.model[1]);
  if (shown.join() !== want.join()) {
    p.push(`O8: the body shows the pictures [${shown.join(', ')}]; it must show [${want.join(', ')}]: every picture but the cover, once, in order`);
  }
  const known = new Set(pictures.map((x) => String(x.id)));
  for (const line of withoutFences(o.body).split('\n')) {
    const m = PICTURE_LINE.exec(line.trim());
    if (m && !known.has(m[1])) p.push(`O8: the body shows image:${m[1]}, which is not one of the post's pictures`);
  }
  return p;
}

/** O9: body renders to the recovered bodyHtml. */
export function o9(o) {
  const r = bodyEquivalent(o);
  return r.equal ? [] : [`O9: body does not render to bodyHtml: ${r.difference}`];
}

/** O10 (one post): its attachments are { id, label, href, bytes }, on disk at that size, and linked once by their label. */
export function o10(o, ctx = {}) {
  if (!Array.isArray(o.attachments)) return ['O10: attachments must be a list'];
  const p = [];
  const hrefRe = new RegExp(`^/files/news/${escRe(o.slug)}/[a-z0-9][a-z0-9._-]*\\.(?:pdf|doc|docx)$`);
  const bodyLinks = bodyBlocks(o.body, o.pictures).flatMap((b) => b.links);
  o.attachments.forEach((a, i) => {
    const at = `attachment ${isObject(a) && a.id !== undefined ? a.id : `#${i + 1}`}`;
    if (!isObject(a) || Object.keys(a).sort().join() !== [...ATTACHMENT_KEYS].sort().join()) {
      p.push(`O10: ${at} must be exactly { ${ATTACHMENT_KEYS.join(', ')} }`);
      return;
    }
    if (!isWhole(a.id)) p.push(`O10: ${at}: id ${JSON.stringify(a.id)} is not a positive integer`);
    if (!clean(a.label)) p.push(`O10: ${at}: label must be text, not empty, without CR or a space or line break at either end`);
    if (typeof a.href !== 'string' || !hrefRe.test(a.href)) {
      p.push(`O10: ${at}: href ${JSON.stringify(a.href)} is not /files/news/${o.slug}/<lowercase name>.pdf, .doc or .docx`);
      return;
    }
    if (ctx.files && !ctx.files.has(a.href)) p.push(`O10: ${at}: public${a.href} does not exist`);
    else if (ctx.files && ctx.files.get(a.href) !== a.bytes) p.push(`O10: ${at}: bytes is ${JSON.stringify(a.bytes)}, but public${a.href} has ${ctx.files.get(a.href)}`);
    const to = bodyLinks.filter((l) => l.href === a.href);
    if (to.length !== 1) p.push(`O10: ${at}: the body links ${a.href} ${to.length} times; it must link it once`);
    else if (to[0].text !== a.label) p.push(`O10: ${at}: the link to ${a.href} reads ${show(to[0].text)}, but the label is ${show(String(a.label))}`);
  });
  return p;
}

/** O10 (all posts): in post id order the attachment ids run 1..A without a gap. */
export function o10Ids(posts) {
  const ids = byId(posts).flatMap((o) => attachmentList(o).map((a) => a.id));
  const i = ids.findIndex((id, k) => id !== k + 1);
  return i === -1 ? [] : [`O10: in post id order the attachment ids must run 1..${ids.length} without a gap; attachment ${i + 1} has id ${JSON.stringify(ids[i])}`];
}

/** O11 (all posts): every file under public/files/news is a picture or an attachment of a post. */
export function o11(posts, ctx = {}) {
  if (!ctx.files) return [];
  const used = new Set(posts.flatMap((o) => [...pictureList(o).map((x) => x.src), ...attachmentList(o).map((a) => a.href)]));
  return [...ctx.files.keys()]
    .filter((f) => !used.has(f))
    .sort()
    .map((f) => `O11: public${f} is neither a picture nor an attachment of a post`);
}

/** O12: the post fits the admin's limits, and its one-line fields are one line (the admin would join them). */
export function o12(o) {
  const fields = [
    ['title', o.title, 'title'], ['excerpt', o.excerpt, 'excerpt'], ['description', o.description, 'description'],
    ['imageAlt', o.imageAlt, 'imageAlt'], ...attachmentList(o).map((a) => [`attachment ${a.id} label`, a.label, 'label']),
    ['body', o.body, 'body'],
  ];
  return limits('O12', fields, ORIGINAL_LIMITS);
}

function limits(rule, fields, max) {
  const p = [];
  for (const [name, v, kind] of fields) {
    if (typeof v !== 'string') continue;
    const n = chars(v);
    if (n > max[kind]) p.push(`${rule}: ${name} has ${n} characters; the admin saves at most ${max[kind]}`);
    if (kind !== 'body' && /[\t\n]| {2}/.test(v)) p.push(`${rule}: ${name} must be one line, without tabs or double spaces (the admin would join them)`);
  }
  return p;
}

/** The rules of one original. ctx.files maps '/files/news/<slug>/<name>' to its size in bytes. */
export function checkOriginal(entry, ctx = {}) {
  const p = [...o1(entry), ...o2(entry)];
  const o = entry.data;
  if (!isObject(o)) return p;
  return [...p, ...o4(o), ...o5(o), ...o6(o, ctx), ...o7(o), ...o8(o), ...o9(o), ...o10(o, ctx), ...o12(o)];
}

/** The rules that look at all originals together: O3, the id runs of O6 and O10, and O11. */
export function checkOriginalSet(entries, ctx = {}) {
  const posts = entries.map((e) => e.data).filter(isObject);
  return [...o3(posts), ...o6Ids(posts), ...o10Ids(posts), ...o11(posts, ctx)];
}

// ---------- the translations ----------

/** Length ratio bounds of a body, source language → translation language. */
export const RATIO = {
  bg: { en: [0.68, 1.18], fr: [0.76, 1.31], de: [0.74, 1.27], uk: [0.75, 1.3], it: [0.77, 1.34], es: [0.78, 1.35] },
  en: { fr: [0.83, 1.43], de: [0.79, 1.37], uk: [0.84, 1.46], it: [0.83, 1.44], es: [0.84, 1.46], bg: [0.83, 1.44] },
};
export const RATIO_OTHER = [0.6, 1.7];
/** Bounds for title, description and coverAlt when the original's has at least 20 characters. */
export const FIELD_RATIO = [0.4, 2.5];
/** The admin's limits for a news translation, in characters. */
export const TRANSLATION_LIMITS = { title: 190, excerpt: 300, description: 300, coverAlt: 300, label: 190, body: 80000 };

const labelsOf = (t) => (isObject(t.attachments) ? Object.entries(t.attachments).filter(([, v]) => typeof v === 'string') : []);

/** The translation's text fields as [name, value]: title, description, coverAlt, body and the labels. */
function textFields(t) {
  const out = [];
  for (const k of ['title', 'description', 'coverAlt', 'body']) if (typeof t[k] === 'string') out.push([k, t[k]]);
  for (const [id, label] of labelsOf(t)) out.push([`attachments.${id}`, label]);
  return out;
}

/** Each field present on both sides as [name, original, translation]; the body as bodyText(). */
function fieldPairs(t, o, opts) {
  const out = [];
  const add = (name, a, b) => {
    if (typeof a === 'string' && typeof b === 'string') out.push([name, a, b]);
  };
  add('title', o.title, t.title);
  add('description', o.description, t.description);
  add('coverAlt', o.imageAlt, t.coverAlt);
  for (const a of attachmentList(o)) add(`attachments.${a.id}`, a.label, isObject(t.attachments) ? t.attachments[String(a.id)] : undefined);
  if (typeof o.body === 'string' && typeof t.body === 'string') out.push(['body', bodyText(o.body, o.pictures, opts), bodyText(t.body, o.pictures, opts)]);
  return out;
}

/** T1 (one file): the name is <slug>.<lang>.json, the original exists and is in another language. */
export function t1(file, originals) {
  const m = TRANSLATION_RE.exec(file);
  if (!m) return [`T1: ${file} is not named <slug>.<lang>.json, lang one of ${LANGS.join(', ')}`];
  const o = originals.get(m[1]);
  if (!o) return [`T1: there is no original content/news/${m[1]}.json`];
  if (o.lang === m[2]) return [`T1: content/news/${m[1]}.json is itself in ${m[2]}`];
  return [];
}

/** T1 (the set): every original has a translation into each of `langs` but its own. `have` holds the file names. */
export function t1Missing(posts, have, langs = LANGS) {
  const p = [];
  for (const o of posts) {
    for (const lang of langs) {
      if (lang !== o.lang && !have.has(`${o.slug}.${lang}.json`)) p.push(`T1: ${o.slug}.${lang}.json is missing`);
    }
  }
  return p;
}

function unknownKeys(t) {
  const p = [];
  const unknown = Object.keys(t).filter((k) => !TRANSLATION_KEYS.includes(k));
  if (unknown.length) p.push(`T2: unknown key(s) ${unknown.join(', ')}`);
  const hash = isObject(t.sourceHash) ? Object.keys(t.sourceHash).filter((k) => !HASH_KEYS.includes(k)) : [];
  if (hash.length) p.push(`T2: sourceHash has unknown key(s) ${hash.join(', ')}`);
  return p;
}

/** T2: only the keys of a translation, in order, and the bytes of the canonical form. */
export function t2(entry) {
  const t = entry.data;
  if (!isObject(t)) return [`T2: ${entry.error ?? 'the file is not a JSON object'}`];
  const unknown = unknownKeys(t);
  if (unknown.length) return unknown;
  const order = TRANSLATION_KEYS.filter((k) => k in t);
  if (Object.keys(t).join() !== order.join()) return [`T2: the keys must be in the order ${order.join(', ')}`];
  if (entry.text !== jsonText(canonicalTranslation(t))) {
    return [`T2: the file is not in canonical form (two-space JSON, keys in order, a final newline): node scripts/check-news.mjs --stamp ${entry.file.replace(/\.json$/, '')} writes it`];
  }
  return [];
}

/**
 * T3: the keys that must be there, and only those the original calls for. With stamping (the check before --stamp and
 * --restamp), excerpt and sourceHash may be missing: the stamp writes them.
 */
export function t3(t, o, { stamping = false } = {}) {
  const p = [];
  for (const k of ['title', 'excerpt', 'body']) {
    if (stamping && k === 'excerpt') continue;
    if (typeof t[k] !== 'string') p.push(`T3: ${k} ${t[k] === undefined ? 'is missing' : 'must be text'}`);
  }
  if (t.origin !== 'seed') p.push(`T3: origin must be "seed", not ${JSON.stringify(t.origin)}`);
  if (t.sourceHash === undefined && !stamping) p.push('T3: sourceHash is missing: --stamp writes it');
  else if (t.sourceHash !== undefined && !isObject(t.sourceHash)) p.push('T3: sourceHash must be an object');
  if (!realDay(t.translatedAt)) p.push(`T3: translatedAt must be the day of the translation, YYYY-MM-DD, not ${JSON.stringify(t.translatedAt)}`);
  const own = (key, needed, why) => {
    if (needed && typeof t[key] !== 'string') p.push(`T3: ${key} ${t[key] === undefined ? 'is missing' : 'must be text'}: ${why}`);
    if (!needed && t[key] !== undefined) p.push(`T3: ${key} must not be there: the original has none`);
  };
  own('description', typeof o.description === 'string', 'the original has a description');
  own('coverAlt', o.cover !== null && o.cover !== undefined, 'the original has a cover picture');
  const ids = attachmentList(o).map((a) => String(a.id));
  if (!ids.length) {
    if (t.attachments !== undefined) p.push('T3: attachments must not be there: the original has none');
  } else if (!isObject(t.attachments)) {
    p.push(`T3: attachments ${t.attachments === undefined ? 'is missing' : 'must be an object'}: label the original's attachments ${ids.join(', ')}`);
  } else {
    const have = Object.keys(t.attachments);
    if (have.join() !== [...ids].sort((a, b) => a - b).join()) p.push(`T3: attachments must label exactly the attachments ${ids.join(', ')}, not ${have.join(', ') || 'none'}`);
    for (const id of have) if (typeof t.attachments[id] !== 'string') p.push(`T3: attachments.${id} must be text`);
  }
  return p;
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x09\x0B-\x1F\x7F]/;
const HTML_TAG = /<[A-Za-z/!]/;
const ENTITY = /&(?:[A-Za-z]+|#[0-9]+|#[xX][0-9A-Fa-f]+);/;

/** T4: every string is clean; outside fences no U+FFFD, control character, HTML or entity; plain fields hold no Markdown. */
export function t4(t) {
  const p = [];
  const fields = [['excerpt', t.excerpt, false], ...textFields(t).map(([name, v]) => [name, v, true])];
  for (const [name, v, scan] of fields) {
    if (typeof v !== 'string') continue;
    if (!clean(v)) p.push(`T4: ${name} ${v.trim() === '' ? 'is empty' : 'has a CR, or a space or line break at either end'}`);
    if (!scan) continue;
    const s = name === 'body' ? withoutFences(v) : v;
    if (s.includes('\u{fffd}')) p.push(`T4: ${name} has U+FFFD, a broken character`);
    const control = CONTROL.exec(s);
    if (control) p.push(`T4: ${name} has the control character U+${control[0].charCodeAt(0).toString(16).padStart(4, '0').toUpperCase()}`);
    const tag = HTML_TAG.exec(s);
    if (tag) p.push(`T4: ${name} has HTML: ${show(s.slice(tag.index, tag.index + 30))}`);
    const entity = ENTITY.exec(s);
    if (entity) p.push(`T4: ${name} has the HTML entity ${entity[0]}: write the character itself`);
    if (name !== 'body' && /\*\*|\]\(|`/.test(s)) p.push(`T4: ${name} is plain text: no **, ]( or backtick`);
  }
  return p;
}

/** T5: the excerpt is the one the body gives. */
export function t5(t) {
  if (typeof t.body !== 'string' || typeof t.excerpt !== 'string' || t.excerpt === newsExcerpt(t.body)) return [];
  return ['T5: excerpt is not the one the body gives (newsExcerpt): --stamp writes it'];
}

/** T6: sourceHash has a hash of each translated field of the original's current text, and nothing else. */
export function t6(t, o, lang) {
  if (!isObject(t.sourceHash)) return [];
  const name = `${o.slug}.${lang}`;
  const want = expectedHashes(o, t);
  const got = t.sourceHash;
  const missing = [];
  const extra = [];
  const stale = [];
  const compare = (key, field, have, need) => {
    if (typeof have !== 'string') missing.push(key);
    else if (have !== need) stale.push(field);
  };
  for (const key of Object.keys(want)) if (key !== 'attachments') compare(key, SOURCE_FIELD[key], got[key], want[key]);
  for (const key of Object.keys(got)) if (!(key in want)) extra.push(key);
  if (want.attachments) {
    const have = isObject(got.attachments) ? got.attachments : {};
    for (const [id, hash] of Object.entries(want.attachments)) compare(`attachments.${id}`, `label of attachment ${id}`, have[id], hash);
    for (const id of Object.keys(have)) if (!(id in want.attachments)) extra.push(`attachments.${id}`);
  }
  const p = [];
  if (missing.length) p.push(`T6: sourceHash has no ${missing.join(', ')}: node scripts/check-news.mjs --stamp ${name} writes it`);
  if (extra.length) p.push(`T6: sourceHash has ${extra.join(', ')}, which the file does not translate: node scripts/check-news.mjs --stamp ${name} drops it`);
  if (stale.length) {
    p.push(`T6: the original's ${stale.join(', ')} changed after this file was translated: update the translation, then run node scripts/check-news.mjs --restamp ${name}`);
  }
  return p;
}

function describe(m) {
  if (!m) return 'nothing';
  if (m[0] === 'pre') return 'a diagram (```)';
  if (m[0] === 'figure') return `picture ${m[1]}${m[2] ? ' without alt text' : ''}`;
  if (m[0] === 'ul' || m[0] === 'ol') return `a list (${m[0]}) of ${m[1].length} item(s)`;
  return `${m[0]} with ${describeInline(m.slice(2, 5))}, ${m[1]} line break(s)`;
}

const describeInline = ([strong, em, list]) => `${strong} bold, ${em} italic, ${list.length ? `links ${list.join(' ')}` : 'no links'}`;
const kind = (m) => (m[0] === 'ul' || m[0] === 'ol' ? `${m[0]}:${m[1].length}` : m[0]);

/**
 * T7: the translated body has the original's skeleton: the same blocks in the same order, list lengths, line breaks,
 * bold and italic counts per block, hrefs, picture ids and fences.
 */
export function t7(t, o) {
  if (typeof t.body !== 'string' || typeof o.body !== 'string') return [];
  const a = bodyBlocks(o.body, o.pictures);
  const b = bodyBlocks(t.body, o.pictures);
  const ma = a.map((x) => x.model);
  const mb = b.map((x) => x.model);
  if (JSON.stringify(ma) === JSON.stringify(mb)) return [];
  const where = (i) => `body block ${i + 1}${a[i] && a[i].text ? ` (${show(a[i].text, 30)})` : ''}`;
  if (ma.map(kind).join() !== mb.map(kind).join()) {
    let i = 0;
    while (i < ma.length && i < mb.length && kind(ma[i]) === kind(mb[i])) i++;
    return [`T7: the body has ${mb.length} blocks and the original ${ma.length}; they part at ${where(i)}: the original has ${describe(ma[i])}, the translation ${describe(mb[i])}`];
  }
  const p = [];
  ma.forEach((x, i) => {
    const y = mb[i];
    if (JSON.stringify(x) === JSON.stringify(y)) return;
    if (x[0] === 'pre') p.push(`T7: ${where(i)}: the diagram differs from the original's; copy fences unchanged`);
    else if (x[0] === 'ul' || x[0] === 'ol') {
      x[1].forEach((item, j) => {
        if (JSON.stringify(item) !== JSON.stringify(y[1][j])) {
          p.push(`T7: ${where(i)}, item ${j + 1}: the original has ${describeInline(item)}; the translation ${describeInline(y[1][j])}`);
        }
      });
    } else p.push(`T7: ${where(i)}: the original has ${describe(x)}; the translation ${describe(y)}`);
  });
  return p;
}

/** T8: the body links each attachment once, with the translated label as the link text. */
export function t8(t, o) {
  if (typeof t.body !== 'string' || !isObject(t.attachments)) return [];
  const p = [];
  const bodyLinks = bodyBlocks(t.body, o.pictures).flatMap((b) => b.links);
  for (const a of attachmentList(o)) {
    const label = t.attachments[String(a.id)];
    if (typeof label !== 'string') continue;
    const to = bodyLinks.filter((l) => l.href === a.href);
    if (to.length !== 1) p.push(`T8: the body links ${a.href} ${to.length} times; it must link it once (attachment ${a.id})`);
    else if (to[0].text !== label) p.push(`T8: the link to ${a.href} reads ${show(to[0].text)}, but attachments.${a.id} is ${show(label)}: they must be the same`);
  }
  return p;
}

/** T9: each field keeps the original's figures, codes, dates, amounts, e-mail addresses and URLs, and adds none. */
export function t9(t, o) {
  const p = [];
  for (const [name, a, b] of fieldPairs(t, o)) {
    const fa = facts(a);
    const fb = facts(b);
    for (const k of FACT_KINDS) {
      const missing = [...fa[k]].filter((x) => !fb[k].has(x));
      const extra = [...fb[k]].filter((x) => !fa[k].has(x));
      if (!missing.length && !extra.length) continue;
      const what = [missing.length ? `missing ${quoteAll(missing)}` : '', extra.length ? `extra ${quoteAll(extra)}` : ''];
      p.push(`T9: ${name}: ${k} ${what.filter(Boolean).join('; ')}`);
    }
  }
  return p;
}

/** T10: a kept term of the glossary that a field of the original holds is in the translated field too. */
export function t10(t, o, glossary = { kept: [] }) {
  const p = [];
  for (const [name, a, b] of fieldPairs(t, o)) {
    for (const term of glossary.kept) {
      if (hasTerm(a, term) && !hasTerm(b, term)) p.push(`T10: ${name}: ${JSON.stringify(term)} stays as written (glossary: Kept as written), but the translation lacks it`);
    }
  }
  return p;
}

/**
 * T11: where a field of the original holds the Original cell of a Fixed renderings row, the translated field holds the
 * cell of its language. Diagrams are left out: they stay in the source language.
 */
export function t11(t, o, lang, glossary = { fixed: [] }) {
  const p = [];
  for (const [name, a, b] of fieldPairs(t, o, { fences: false })) {
    for (const row of glossary.fixed) {
      const want = row.cells[lang];
      if (want && a.includes(row.original) && !b.includes(want)) {
        p.push(`T11: ${name}: the original has ${JSON.stringify(row.original)}, so the translation must have ${JSON.stringify(want)} (glossary: Fixed renderings)`);
      }
    }
  }
  return p;
}

const NOT_UK = /[ыэёъЫЭЁЪ]/gu;
const NOT_BG = /[іїєґыэёІЇЄҐЫЭЁ]/gu;
const CYRILLIC = /[\u{400}-\u{4ff}]/gu;

/** T12: Ukrainian without Russian-only letters, Bulgarian without Ukrainian and Russian ones, others without Cyrillic but amounts. */
export function t12(t, lang) {
  const p = [];
  const re = lang === 'uk' ? NOT_UK : lang === 'bg' ? NOT_BG : CYRILLIC;
  for (const [name, v] of textFields(t)) {
    let s = name === 'body' ? withoutFences(v) : v;
    if (re === CYRILLIC) s = s.replace(AMOUNT, ' ');
    const letters = [...new Set(s.match(re) ?? [])];
    if (!letters.length) continue;
    const words = [...new Set(s.split(/\s+/).filter((w) => w.search(re) !== -1))].slice(0, 3);
    const what = re === CYRILLIC ? 'Cyrillic letters (only amounts in лв. may keep them)' : `the letter(s) ${letters.join(' ')}`;
    p.push(`T12: ${name}: ${lang} text must not have ${what}: ${quoteAll(words)}`);
  }
  return p;
}

/** T13: no title, description, alt text, label, paragraph, heading or list item is left as in the original, unless it is terms only. */
export function t13(t, o, glossary = { kept: [] }) {
  const p = [];
  const same = (a, b) => typeof a === 'string' && typeof b === 'string' && squash(a) === squash(b) && !termsOnly(a, glossary.kept);
  for (const [name, a, b] of [['title', o.title, t.title], ['description', o.description, t.description], ['coverAlt', o.imageAlt, t.coverAlt]]) {
    if (same(a, b)) p.push(`T13: ${name} is not translated: ${show(b)}`);
  }
  for (const a of attachmentList(o)) {
    const b = isObject(t.attachments) ? t.attachments[String(a.id)] : undefined;
    if (same(a.label, b)) p.push(`T13: attachments.${a.id} is not translated: ${show(b)}`);
  }
  if (typeof o.body !== 'string' || typeof t.body !== 'string') return p;
  const x = bodyBlocks(o.body, o.pictures);
  const y = bodyBlocks(t.body, o.pictures);
  // Blocks line up only when T7's kinds do; otherwise T7 speaks.
  if (x.length !== y.length || x.some((blk, i) => blk.tag !== y[i].tag || blk.units.length !== y[i].units.length)) return p;
  x.forEach((blk, i) => {
    blk.units.forEach((unit, j) => {
      if (!same(unit, y[i].units[j])) return;
      const part = blk.units.length > 1 ? `, item ${j + 1}` : blk.tag === 'figure' ? ', the picture\'s alt text' : '';
      p.push(`T13: body block ${i + 1} (${blk.tag}${part}) is not translated: ${show(unit)}`);
    });
  });
  return p;
}

const MOCK = new RegExp(`^(?:#{2,3} +|- +|[0-9]{1,9}\\. +|!\\[)?\\[(?:${LANGS.join('|')})\\] `);

/** T14: no field and no body line starts with "[xx] ", the Translator's mock output. */
export function t14(t) {
  const p = [];
  for (const [name, v] of textFields(t)) {
    if (name !== 'body') {
      if (MOCK.test(v)) p.push(`T14: ${name} starts with ${show(v.slice(0, 5))}: that is the Translator's mock output`);
      continue;
    }
    for (const line of withoutFences(v).split('\n')) {
      if (MOCK.test(line.trim())) p.push(`T14: a body line starts with the Translator's mock prefix: ${show(line.trim())}`);
    }
  }
  return p;
}

/** T15: the body's length against the original's within RATIO; title, description and coverAlt within FIELD_RATIO. */
export function t15(t, o, lang) {
  const p = [];
  const check = (name, a, b, [lo, hi], floor) => {
    if (typeof a !== 'string' || typeof b !== 'string') return;
    const la = chars(a);
    if (la < floor) return;
    const r = chars(b) / la;
    if (r < lo || r > hi) {
      p.push(`T15: ${name}: ${chars(b)} characters against the original's ${la} (ratio ${r.toFixed(2)}); ${o.lang} to ${lang} must lie within ${lo}-${hi}`);
    }
  };
  if (typeof o.body === 'string' && typeof t.body === 'string') check('body text', newsText(o.body), newsText(t.body), RATIO[o.lang]?.[lang] ?? RATIO_OTHER, 200);
  check('title', o.title, t.title, FIELD_RATIO, 20);
  check('description', o.description, t.description, FIELD_RATIO, 20);
  check('coverAlt', o.imageAlt, t.coverAlt, FIELD_RATIO, 20);
  return p;
}

/** T16: the translation fits the admin's limits, and its one-line fields are one line (the admin would join them). */
export function t16(t) {
  const fields = [
    ['title', t.title, 'title'], ['excerpt', t.excerpt, 'excerpt'], ['description', t.description, 'description'],
    ['coverAlt', t.coverAlt, 'coverAlt'], ...labelsOf(t).map(([id, v]) => [`attachments.${id}`, v, 'label']), ['body', t.body, 'body'],
  ];
  return limits('T16', fields, TRANSLATION_LIMITS);
}

/**
 * All rules of one translation file. `entry` is { file, text, data, error } as read; `originals` maps each slug to
 * its original; `glossary` is parseGlossary()'s { kept, fixed }, or null without a glossary (T10, T11 and T13 skipped).
 */
export function checkTranslation(entry, originals, glossary = { kept: [], fixed: [] }) {
  const named = t1(entry.file, originals);
  if (named.length) return named;
  const [, slug, lang] = TRANSLATION_RE.exec(entry.file);
  const o = originals.get(slug);
  const form = t2(entry);
  const t = entry.data;
  if (!isObject(t)) return form;
  return [
    ...form, ...t3(t, o), ...t4(t), ...t5(t), ...t6(t, o, lang), ...t7(t, o), ...t8(t, o), ...t9(t, o), ...(glossary ? t10(t, o, glossary) : []),
    ...(glossary ? t11(t, o, lang, glossary) : []), ...t12(t, lang), ...(glossary ? t13(t, o, glossary) : []), ...t14(t), ...t15(t, o, lang), ...t16(t),
  ];
}

// ---------- the stamp (--stamp, --restamp) ----------

/** Why a file may not be stamped: T1, unknown keys and T3, apart from the excerpt and sourceHash it writes. [] when it may. */
export function stampProblems(entry, originals) {
  const named = t1(entry.file, originals);
  if (named.length) return named;
  const t = entry.data;
  if (!isObject(t)) return [`T2: ${entry.error ?? 'the file is not a JSON object'}`];
  return [...unknownKeys(t), ...t3(t, originals.get(TRANSLATION_RE.exec(entry.file)[1]), { stamping: true })];
}

/**
 * The translation as --stamp writes it: excerpt := newsExcerpt(body); sourceHash keeps every hash it has,
 * gets the missing ones from the current original and loses those of fields the file does not have; keys in file
 * order. With restamp (--restamp) every hash is taken anew from the current original.
 */
export function stamp(t, o, { restamp = false } = {}) {
  const next = { ...t, excerpt: newsExcerpt(t.body) };
  const had = isObject(t.sourceHash) ? t.sourceHash : {};
  const keep = (have, fresh) => (!restamp && typeof have === 'string' ? have : fresh);
  const hash = {};
  for (const [key, value] of Object.entries(expectedHashes(o, next))) {
    if (key !== 'attachments') {
      hash[key] = keep(had[key], value);
      continue;
    }
    const old = isObject(had.attachments) ? had.attachments : {};
    hash.attachments = Object.fromEntries(Object.entries(value).map(([id, h]) => [id, keep(old[id], h)]));
  }
  return canonicalTranslation({ ...next, sourceHash: hash });
}

// ---------- the glossary ----------

const TABLE_HEADER = ['Original', ...LANGS];

/**
 * The two machine-read sections of content/glossary/news.md: the terms of the first fenced block after
 * "## Kept as written", and the rows of the table after "## Fixed renderings" as { original, cells: { <lang>: text or
 * null } } (a cell holding "–" or nothing is null: no rule). problems says what is missing or malformed.
 */
export function parseGlossary(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const problems = [];
  const section = (title) => {
    const at = lines.findIndex((l) => l.trim() === `## ${title}`);
    if (at === -1) problems.push(`the section "## ${title}" is missing`);
    return at;
  };
  // The index of the first line after `from`, before the next "## " heading, that passes `test`; -1 when none does.
  const next = (from, test) => {
    for (let i = from + 1; i < lines.length && !/^## /.test(lines[i]); i++) if (test(lines[i].trim())) return i;
    return -1;
  };

  const kept = [];
  const k = section('Kept as written');
  if (k !== -1) {
    const open = next(k, (l) => l.startsWith('```'));
    if (open === -1) problems.push('"## Kept as written" has no fenced block');
    else {
      let i = open + 1;
      for (; i < lines.length && lines[i].trim() !== '```'; i++) {
        const term = lines[i].trim();
        if (term === '') continue;
        if (kept.includes(term)) problems.push(`Kept as written lists ${JSON.stringify(term)} twice`);
        else kept.push(term);
      }
      if (i === lines.length) problems.push('the fenced block of "## Kept as written" is not closed');
    }
  }

  const fixed = [];
  const f = section('Fixed renderings');
  if (f !== -1) {
    const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    const head = next(f, (l) => l.startsWith('|'));
    if (head === -1) problems.push('"## Fixed renderings" has no table');
    else if (cells(lines[head]).join('|') !== TABLE_HEADER.join('|')) problems.push(`the Fixed renderings table must start with | ${TABLE_HEADER.join(' | ')} |`);
    else if (!/^\|(?:\s*:?-+:?\s*\|){8}$/.test(lines[head + 1]?.trim() ?? '')) problems.push('the Fixed renderings table has no separator row after its header');
    else {
      for (let i = head + 2; i < lines.length && lines[i].trim().startsWith('|'); i++) {
        const row = cells(lines[i]);
        if (row.length !== TABLE_HEADER.length) {
          problems.push(`Fixed renderings: the row ${show(lines[i].trim(), 40)} has ${row.length} cells, not ${TABLE_HEADER.length}`);
          continue;
        }
        const [original, ...rest] = row;
        if (original === '' || original === '–') {
          problems.push(`Fixed renderings: the row ${show(lines[i].trim(), 40)} has no Original`);
          continue;
        }
        if (fixed.some((r) => r.original === original)) problems.push(`Fixed renderings has two rows for ${JSON.stringify(original)}`);
        fixed.push({ original, cells: Object.fromEntries(LANGS.map((lang, j) => [lang, rest[j] === '' || rest[j] === '–' ? null : rest[j]])) });
      }
    }
  }
  return { kept, fixed, problems };
}

// ---------- the command line ----------

const NAME_RE = new RegExp(`^[a-z0-9-]+\\.(?:${LANGS.join('|')})$`);

/**
 * The arguments of check-news.mjs: { mode: 'check' | 'stamp' | 'restamp', partial, lang, names, help }, or { error }.
 * A name is <slug>.<lang>, also written with .json or a folder. --lang and names exclude each other; --restamp takes
 * names only, so it never rewrites a file nobody named.
 */
export function parseArgs(argv) {
  const out = { mode: 'check', partial: false, lang: null, names: [], help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--partial') out.partial = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--stamp' || a === '--restamp') {
      if (out.mode !== 'check' && out.mode !== a.slice(2)) return { error: '--stamp and --restamp exclude each other' };
      out.mode = a.slice(2);
    } else if (a === '--lang' || a.startsWith('--lang=')) {
      const lang = a === '--lang' ? argv[++i] : a.slice('--lang='.length);
      if (!LANGS.includes(lang)) return { error: `--lang takes one of ${LANGS.join(', ')}` };
      if (out.lang && out.lang !== lang) return { error: 'give --lang once' };
      out.lang = lang;
    } else if (a.startsWith('-')) return { error: `unknown option ${a}` };
    else {
      const name = a.replace(/^.*[\\/]/, '').replace(/\.json$/, '');
      if (!NAME_RE.test(name)) return { error: `${a} is not the name of a translation (<slug>.<lang>)` };
      if (!out.names.includes(name)) out.names.push(name);
    }
  }
  if (out.lang && out.names.length) return { error: 'give either --lang or file names, not both' };
  if (out.mode === 'restamp' && !out.names.length) return { error: '--restamp takes the names of the files to restamp (<slug>.<lang>), and only them' };
  return out;
}
