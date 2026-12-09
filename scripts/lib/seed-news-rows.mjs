// The news rows of database/seed.sql and of migrations 005-012, as entries
// for seed-sql.mjs. They come from content/news/, read through news.mjs: the originals (<slug>.json) and their seed
// translations (<slug>.<lang>.json). The ids are the files' own (posts 1..n in publish order, then pictures and
// attachments counted on over the posts), so Set up (seed.sql) and Apply (the migrations) give the same rows.
// Anything the rows can't be built from throws, naming the file and the field. npm run check:news checks the same
// files more closely; run it first.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { newsExcerpt } from '../../src/lib/markdown.ts';
import { POST_SLUG_RE } from '../../src/lib/slug.ts';
import {
  ATTACHMENT_KEYS, LANGS, ORIGINAL_KEYS, PICTURE_KEYS, ROOT, SOURCE_FIELD, TRANSLATION_KEYS, expectedHashes, readOriginals,
  readTranslations,
} from './news.mjs';
import { SEED_TIME } from './seed-sql.mjs';

/** @typedef {import('./seed-sql.mjs').SeedEntry} SeedEntry */

const NEWS = 'content/news';

/** The translated fields of a translation file and their news_translations columns, in column order. */
const COLUMNS = { title: 'title', excerpt: 'excerpt', description: 'description', coverAlt: 'cover_alt', body: 'body_md' };

const STAMP = 'npm run check:news -- --stamp';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const whole = (v) => Number.isInteger(v) && v >= 0;
const positive = (v) => Number.isInteger(v) && v > 0;
const bad = (where, msg) => new Error(`${where}: ${msg}`);

/** 'YYYY-MM-DDTHH:MM:SSZ' and a real time: V8 would read 2026-02-30 as 2 March. */
const utcTime = (v) =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v.replace('Z', '.000Z');

// Control characters other than tab and line feed. seed-sql.mjs refuses a carriage return and drops a NUL, so a value
// holding one would not reach the database as written (or as fingerprinted).
// eslint-disable-next-line no-control-regex
const CONTROL = /[\0-\x08\x0B-\x1F]/;

/** A value stored as text: a string with something in it besides white space, and no control character. */
function text(where, key, v) {
  if (typeof v !== 'string' || !/\S/.test(v)) throw bad(where, `${key} must be a non-empty string`);
  const c = CONTROL.exec(v);
  if (c) throw bad(where, `${key} holds the control character U+${c[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
  return v;
}

function knownKeys(where, obj, keys, what = '') {
  const unknown = Object.keys(obj).filter((k) => !keys.includes(k));
  if (unknown.length) throw bad(where, `unknown keys${what ? ` in ${what}` : ''}: ${unknown.join(', ')}`);
}

/** The size of public<path>, which must be a file. */
function fileSize(where, key, publicDir, path) {
  let st = null;
  try {
    st = statSync(join(publicDir, path));
  } catch {
    // reported below
  }
  if (!st?.isFile()) throw bad(where, `${key} is ${path}, but there is no such file under public/`);
  return st.size;
}

/**
 * The ids of the pictures a news body shows: its picture lines, ![alt](image:N) alone on a line outside ``` fences.
 * This reads the body as newsMarkdownToHtml (src/lib/markdown.ts) does, which shows nothing for an id that isn't one of
 * the post's own pictures.
 */
function pictureRefs(md) {
  const ids = [];
  let fence = false;
  for (const l of md.split('\n')) {
    const line = l.replace(/^[ \t]+|[ \t]+$/g, '');
    if (fence) fence = line !== '```';
    else if (/^```[^`]*$/.test(line)) fence = true;
    else {
      const m = /^!\[[^\]\n]*\]\(image:([1-9][0-9]{0,9})\)$/.exec(line);
      if (m) ids.push(Number(m[1]));
    }
  }
  return ids;
}

function ownPictures(where, post, body) {
  const own = new Set(post.pictures.map((p) => p.id));
  for (const id of pictureRefs(body)) {
    if (!own.has(id)) throw bad(where, `the body shows image:${id}, which isn't one of this post's pictures (${[...own].join(', ') || 'it has none'})`);
  }
}

/** One converted original, checked: what its rows need. */
function original({ file, slug, data: o }, publicDir) {
  const where = `${NEWS}/${file}`;
  for (const k of ['id', 'publishedAt', 'wpId', 'official', 'cover', 'pictures']) {
    if (!Object.hasOwn(o, k)) throw new Error(`${where} isn't converted (no ${k})`);
  }
  knownKeys(where, o, ORIGINAL_KEYS);
  if (!POST_SLUG_RE.test(slug)) throw bad(where, `the file name isn't a post slug (${POST_SLUG_RE})`);
  if (o.slug !== slug) throw bad(where, `slug is ${JSON.stringify(o.slug)}, not the file's name`);
  if (!positive(o.id)) throw bad(where, `id must be a whole number from 1: ${JSON.stringify(o.id)}`);
  if (!LANGS.includes(o.lang)) throw bad(where, `lang is ${JSON.stringify(o.lang)}, not one of ${LANGS.join(', ')}`);
  if (typeof o.official !== 'boolean') throw bad(where, 'official must be true or false');
  if (!utcTime(o.publishedAt)) throw bad(where, `publishedAt must be a UTC time like 2026-02-24T16:49:25Z: ${JSON.stringify(o.publishedAt)}`);
  if (o.date !== o.publishedAt.slice(0, 10)) throw bad(where, `date is ${JSON.stringify(o.date)}, not the day of publishedAt (${o.publishedAt})`);
  if (!positive(o.wpId)) throw bad(where, `wpId must be a whole number from 1: ${JSON.stringify(o.wpId)}`);
  for (const k of ['title', 'excerpt', 'body']) text(where, k, o[k]);
  if (o.description !== undefined) text(where, 'description', o.description);

  if (!Array.isArray(o.pictures)) throw bad(where, 'pictures must be a list');
  const srcRe = new RegExp(`^/files/news/${slug}/[a-z0-9][a-z0-9._-]*\\.([a-z]{3,4})$`);
  const pictures = o.pictures.map((p, i) => {
    const at = `pictures[${i}]`;
    if (!isObject(p)) throw bad(where, `${at} must be an object`);
    knownKeys(where, p, PICTURE_KEYS, at);
    if (!positive(p.id) || !positive(p.width) || !positive(p.height)) throw bad(where, `${at}: id, width and height must be whole numbers from 1`);
    const m = typeof p.src === 'string' ? srcRe.exec(p.src) : null;
    if (!m) throw bad(where, `${at}.src must be a picture under /files/news/${slug}/ (a lowercase name and extension): ${JSON.stringify(p.src)}`);
    fileSize(where, `${at}.src`, publicDir, p.src);
    return { id: p.id, src: p.src, pathBase: p.src.slice(0, -(m[1].length + 1)), ext: m[1], width: p.width, height: p.height };
  });

  const image = o.image ?? null;
  if (o.cover === null) {
    if (image !== null) throw bad(where, 'image is set, but cover is null');
    if (o.imageAlt !== undefined) throw bad(where, 'imageAlt is there, but the post has no cover');
  } else {
    if (!pictures.length || o.cover !== pictures[0].id) {
      throw bad(where, `cover must be null or the id of pictures[0] (${pictures.length ? pictures[0].id : 'there are no pictures'}): ${JSON.stringify(o.cover)}`);
    }
    if (image !== pictures[0].src) throw bad(where, `image must be the cover's src, ${pictures[0].src}: ${JSON.stringify(image)}`);
    text(where, 'imageAlt', o.imageAlt);
  }

  if (!Array.isArray(o.attachments)) throw bad(where, 'attachments must be a list');
  const hrefRe = new RegExp(`^/files/news/${slug}/[a-z0-9][a-z0-9._-]*\\.(pdf|doc|docx)$`);
  const attachments = o.attachments.map((a, i) => {
    const at = `attachments[${i}]`;
    if (!isObject(a)) throw bad(where, `${at} must be an object`);
    knownKeys(where, a, ATTACHMENT_KEYS, at);
    if (!positive(a.id)) throw bad(where, `${at}.id must be a whole number from 1: ${JSON.stringify(a.id)}`);
    text(where, `${at}.label`, a.label);
    const m = typeof a.href === 'string' ? hrefRe.exec(a.href) : null;
    if (!m) throw bad(where, `${at}.href must be a PDF, DOC or DOCX file under /files/news/${slug}/ (a lowercase name): ${JSON.stringify(a.href)}`);
    if (!whole(a.bytes)) throw bad(where, `${at}.bytes must be a whole number: ${JSON.stringify(a.bytes)}`);
    const size = fileSize(where, `${at}.href`, publicDir, a.href);
    if (size !== a.bytes) throw bad(where, `${at}.bytes is ${a.bytes}, but public${a.href} has ${size}`);
    return { id: a.id, label: a.label, href: a.href, ext: m[1], bytes: a.bytes };
  });

  const post = {
    file, slug, data: o, id: o.id, lang: o.lang, official: o.official, date: o.date, publishedAt: o.publishedAt, wpId: o.wpId,
    title: o.title, excerpt: o.excerpt, description: o.description ?? null, cover: o.cover, coverAlt: o.cover === null ? null : o.imageAlt,
    body: o.body, pictures, attachments,
  };
  ownPictures(where, post, o.body);
  return post;
}

/**
 * The hashes a translation of `post` must carry (news.mjs expectedHashes: fingerprints of the original's current
 * fields and attachment labels). Throws when the file isn't stamped (a hash missing or one too many: --stamp writes and
 * drops them) and when a hash was taken of an older original (the translation needs updating, then --restamp).
 */
function checkHashes(where, post, lang, t) {
  const want = expectedHashes(post.data, t);
  const got = t.sourceHash;
  // --stamp fills the hashes in, but only into a file that has the sourceHash key (check-news rule T3).
  if (!isObject(got)) throw new Error(`${where} isn't stamped: sourceHash ${got === undefined ? 'is missing' : "isn't an object"}. Write "sourceHash": {}, then run ${STAMP}`);
  const extra = Object.keys(got).filter((k) => !Object.hasOwn(want, k));
  const wantLabels = want.attachments ?? {};
  if (want.attachments && isObject(got.attachments)) {
    extra.push(...Object.keys(got.attachments).filter((id) => !Object.hasOwn(wantLabels, id)).map((id) => `attachments.${id}`));
  }
  if (extra.length) throw new Error(`${where} isn't stamped: sourceHash has ${extra.join(', ')}, which the file doesn't translate. Run ${STAMP}`);
  const checks = Object.keys(want)
    .filter((k) => k !== 'attachments')
    .map((k) => [k, SOURCE_FIELD[k], got[k], want[k]]);
  for (const [id, hash] of Object.entries(wantLabels)) checks.push([`attachments.${id}`, `label of attachment ${id}`, got.attachments?.[id], hash]);
  for (const [key, field, have, need] of checks) {
    if (have === undefined) throw new Error(`${where} isn't stamped: sourceHash has no ${key}. Run ${STAMP}`);
    if (have !== need) {
      throw new Error(`${where} was translated from an older ${field} of ${NEWS}/${post.file}: update the translation, then run npm run check:news -- --restamp ${post.slug}.${lang}`);
    }
  }
  return want;
}

/** One translation file of `post`, checked. A file that can't be read, is incomplete, isn't stamped or is outdated throws. */
function translation({ file, lang, data: t, error }, post) {
  const where = `${NEWS}/${file}`;
  if (error) throw new Error(`${where} can't be read (${error}): is it still being written?`);
  knownKeys(where, t, TRANSLATION_KEYS);
  const needs = {
    title: true,
    excerpt: true,
    description: post.description !== null,
    coverAlt: post.cover !== null,
    body: true,
    attachments: post.attachments.length > 0,
    origin: true,
    translatedAt: true,
  };
  for (const [key, needed] of Object.entries(needs)) {
    if (needed && t[key] === undefined) throw new Error(`${where} is incomplete: it has no ${key}`);
    if (!needed && t[key] !== undefined) throw bad(where, `${key} is there, but ${NEWS}/${post.file} has no ${key === 'coverAlt' ? 'cover' : key}`);
  }
  for (const key of ['title', 'excerpt', 'description', 'coverAlt', 'body']) if (needs[key]) text(where, key, t[key]);
  if (needs.attachments) {
    const ids = post.attachments.map((a) => String(a.id));
    const labelled = isObject(t.attachments) ? Object.keys(t.attachments) : [];
    if (labelled.length !== ids.length || ids.some((id) => !Object.hasOwn(t.attachments, id))) {
      throw bad(where, `attachments must label exactly the post's attachments (${ids.join(', ')}); it labels ${labelled.join(', ') || 'none'}`);
    }
    for (const id of ids) text(where, `attachments.${id}`, t.attachments[id]);
  }
  if (t.origin !== 'seed') throw bad(where, `origin must be "seed": ${JSON.stringify(t.origin)}`);
  if (typeof t.translatedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t.translatedAt)) {
    throw bad(where, `translatedAt must be the day it was written, YYYY-MM-DD: ${JSON.stringify(t.translatedAt)}`);
  }
  ownPictures(where, post, t.body);
  if (t.excerpt !== newsExcerpt(t.body)) throw new Error(`${where} isn't stamped: its excerpt isn't the one its body gives. Run ${STAMP}`);
  const hashes = checkHashes(where, post, lang, t);

  const sourceHashes = {};
  const origins = {};
  for (const [key, column] of Object.entries(COLUMNS)) {
    if (!needs[key]) continue;
    sourceHashes[column] = hashes[key];
    origins[column] = 'seed';
  }
  return { title: t.title, excerpt: t.excerpt, description: t.description ?? null, coverAlt: t.coverAlt ?? null, body: t.body, labels: t.attachments ?? {}, sourceHashes, origins };
}

const publishOrder = (a, b) => (a.publishedAt < b.publishedAt ? -1 : a.publishedAt > b.publishedAt ? 1 : a.wpId - b.wpId);

/**
 * The news rows, as seed-sql.mjs entries (group 'news') in the order seed.sql writes them: the news_revision setting,
 * then news_posts, news_images and news_attachments by id, then news_translations by language (LANGS order) and post
 * id. news_slug_redirects gets no seed rows: the two Cyrillic WordPress addresses reach /bg/<slug>/ through
 * src/content/redirects.json.
 *
 * state is 'absent' while the originals aren't converted (none has a body; seed.sql then has no news rows),
 * 'complete' when every post has a translation file for each of the other six languages, and 'partial' otherwise.
 * missing names the translation files the entries lack, e.g. 'covid-19.fr.json', in entry order, so
 * stats.translations + missing.length is the number a complete set has (132 for the 22 posts).
 *
 * With translations: false no translation file is read: the rows are those of content/news holding only the
 * originals. There are no news_translations rows, label_i18n is NULL, every translation file is in missing and the
 * state is never 'complete'. This is for seed.sql while the translations are still being written; otherwise a
 * translation file that can't be read, is incomplete, isn't stamped or was made from an older original throws.
 *
 * root is the project folder, with content/news/ and public/ in it.
 *
 * @param {{ translations?: boolean, root?: string }} [options]
 * @returns {{ state: 'absent' | 'partial' | 'complete', entries: SeedEntry[], missing: string[],
 *   stats: { posts: number, images: number, attachments: number, translations: number } }}
 */
export function newsRows({ translations = true, root = ROOT } = {}) {
  const dir = join(root, NEWS);
  const files = readOriginals(dir);
  for (const f of files) if (f.error) throw new Error(`${NEWS}/${f.file} can't be read: ${f.error}`);
  if (!files.some((f) => Object.hasOwn(f.data, 'body'))) {
    return { state: 'absent', entries: [], missing: [], stats: { posts: 0, images: 0, attachments: 0, translations: 0 } };
  }
  const raw = files.find((f) => !Object.hasOwn(f.data, 'body'));
  if (raw) throw new Error(`${NEWS}/${raw.file} isn't converted (no body)`);

  const publicDir = join(root, 'public');
  const posts = files.map((f) => original(f, publicDir));
  const byWpId = new Map();
  for (const p of posts) {
    if (byWpId.has(p.wpId)) throw bad(`${NEWS}/${p.file}`, `wpId ${p.wpId} is ${NEWS}/${byWpId.get(p.wpId).file}'s too`);
    byWpId.set(p.wpId, p);
  }
  // Oldest first, as the ids were given. date is publishedAt's day, so this is also the order of
  // post_date and published_at, and id breaks the site's ties as the import did.
  posts.sort(publishOrder);
  let picture = 0;
  let attachment = 0;
  posts.forEach((p, i) => {
    if (p.id !== i + 1) throw bad(`${NEWS}/${p.file}`, `id is ${p.id}, but it is post ${i + 1} in publish order (publishedAt, then wpId)`);
    for (const pic of p.pictures) {
      if (pic.id !== ++picture) throw bad(`${NEWS}/${p.file}`, `picture ${pic.id} should be ${picture}: picture ids count on from 1 over the posts in id order`);
    }
    for (const a of p.attachments) {
      if (a.id !== ++attachment) throw bad(`${NEWS}/${p.file}`, `attachment ${a.id} should be ${attachment}: attachment ids count on from 1 over the posts in id order`);
    }
  });

  const found = new Map();
  if (translations) {
    const bySlug = new Map(posts.map((p) => [p.slug, p]));
    for (const f of readTranslations(dir)) {
      const post = bySlug.get(f.slug);
      if (!post) throw new Error(`${NEWS}/${f.file} translates ${NEWS}/${f.slug}.json, which isn't there`);
      if (f.lang === post.lang) throw new Error(`${NEWS}/${f.file} would translate ${NEWS}/${post.file} into its own language (${post.lang})`);
      found.set(f.file, translation(f, post));
    }
  }

  const entries = [];
  const add = (table, row) => entries.push({ table, row, group: 'news' });
  add('settings', { name: 'news_revision', value: '1' });
  for (const p of posts) {
    add('news_posts', {
      id: p.id, slug: p.slug, source_lang: p.lang, status: 'published', official: p.official ? 1 : 0, post_date: p.date,
      published_at: p.publishedAt.slice(0, 19).replace('T', ' '), title: p.title, excerpt: p.excerpt, description: p.description,
      cover_image_id: p.cover, cover_alt: p.coverAlt, body_md: p.body, revision: 1, deleted_at: null, created_by: null, updated_by: null,
      created_at: SEED_TIME, updated_at: SEED_TIME,
    });
  }
  for (const p of posts) {
    p.pictures.forEach((pic, i) => {
      add('news_images', {
        id: pic.id, post_id: p.id, path_base: pic.pathBase, ext: pic.ext, widths: '', width: pic.width, height: pic.height, sort_order: i,
        origin: 'seed', created_at: SEED_TIME,
      });
    });
  }
  for (const p of posts) {
    p.attachments.forEach((a, i) => {
      const labels = {};
      for (const lang of LANGS) {
        const t = found.get(`${p.slug}.${lang}.json`);
        if (t) labels[lang] = t.labels[String(a.id)];
      }
      add('news_attachments', {
        id: a.id, post_id: p.id, label: a.label, label_i18n: Object.keys(labels).length ? JSON.stringify(labels) : null, file_path: a.href,
        ext: a.ext, file_bytes: a.bytes, sort_order: i, origin: 'seed', created_at: SEED_TIME,
      });
    });
  }
  const missing = [];
  for (const lang of LANGS) {
    for (const p of posts) {
      if (lang === p.lang) continue;
      const name = `${p.slug}.${lang}.json`;
      const t = found.get(name);
      if (!t) {
        missing.push(name);
        continue;
      }
      add('news_translations', {
        post_id: p.id, locale: lang, title: t.title, excerpt: t.excerpt, description: t.description, cover_alt: t.coverAlt, body_md: t.body,
        source_hashes: JSON.stringify(t.sourceHashes), origins: JSON.stringify(t.origins), updated_by: null, updated_at: SEED_TIME,
      });
    }
  }

  const count = (table) => entries.filter((e) => e.table === table).length;
  return {
    state: missing.length ? 'partial' : 'complete',
    entries,
    missing,
    stats: { posts: posts.length, images: count('news_images'), attachments: count('news_attachments'), translations: count('news_translations') },
  };
}
