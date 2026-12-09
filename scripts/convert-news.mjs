// One-off conversion of the 22 imported posts. Each content/news/<slug>.json gets its post id,
// its WordPress publish time (publishedAt) and post id (wpId), the official flag, its pictures and attachments with
// ids, and its body in news Markdown, converted from bodyHtml. bodyHtml stays as it is: the recovered record.
// Before anything is written, every body must render back to the same tree as its bodyHtml
// (scripts/lib/news.mjs bodyEquivalent). A value already in a file that differs from the computed one (an edited
// body, an id) is never replaced silently: the run stops unless --force is given. A second run changes no byte.
//   node scripts/convert-news.mjs [--force]        (ERGLON_SOURCE=/other/folder overrides SOURCE)
// Reads SOURCE/recovered/news/*.json for the publish times and post ids. Writes only the originals in content/news.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inline } from '../src/lib/markdown.ts';
import { parseHtml } from './lib/html.mjs';
import { NEWS_DIR, ORIGINAL_KEYS, ROOT, bodyEquivalent, canonicalOriginal, jsonText, readOriginals } from './lib/news.mjs';

const SOURCE = process.env.ERGLON_SOURCE ?? 'source';
const RECOVERED = join(SOURCE, 'recovered/news');

/** The two posts whose old addresses were Cyrillic, by recovered file slug (import-news.mjs). */
const SLUG_OVERRIDES = {
  'erglon-group-ltd-shte-uchastva-v-prestizhniya-amcham-ausa-defense-forum': 'erglon-group-ltd-amcham-ausa-defense-forum',
  'thruezhision-positions': 'thruvision-positions',
};

/**
 * Official posts: their translations are labelled as unofficial. They are the 9 procurement notices
 * ("обявява публична покана", "Процедура за избор на изпълнител"), which carry all 77 attachments, and the 3 posts
 * announcing that an EU project started. The 7 job adverts and the 3 company posts are not official.
 */
const OFFICIAL = new Set([
  'softuerni-produkti', 'modul-thruvision', 'el-module', 'thruvision-positions', 'thruvision-proekt',
  'bg16rfop002-1-005-0264-c01', 'dostavka-na-materiali-za-sazdavane-na-termalen-3d-ai-imidjing',
  'procedura-za-izpalnitel-dostavka-na-optichni-leshti', 'dostavka-na-senzori',
  'thruvision', 'covid-19', 'inovativno-ustroistvo-za-termalen-3d-ai-imaging',
]);

const args = process.argv.slice(2);
if (args.some((a) => a !== '--force')) {
  console.error('usage: node scripts/convert-news.mjs [--force]');
  process.exit(2);
}
const FORCE = args.includes('--force');

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const positive = (v) => Number.isInteger(v) && v > 0;
/** An attribute that holds a whole number, as a number; NaN otherwise. */
const attrInt = (v) => (/^[1-9][0-9]*$/.test(v ?? '') ? Number(v) : NaN);

// ---------------------------------------------------------------------------------------------------------------
// bodyHtml to news Markdown. News Markdown has no escapes, so anything it could only write as markup is an error.
// The equivalence check after it is the proof; these errors only say early what went wrong.
// ---------------------------------------------------------------------------------------------------------------

/** Whether [x](href) is a link: the renderer's own URL rule, and nothing in href that would end it early. */
const linkable = (href) => !/[) \t\n]/.test(href) && inline(`[x](${href})`).startsWith('<a ');
const blank = (n) => n.type === 'text' && /^[ \t\n]*$/.test(n.text);

function inlineMd(nodes, where) {
  let s = '';
  for (const n of nodes) {
    if (n.type === 'text') {
      if (/[*`[\]\n]/.test(n.text)) throw new Error(`${where}: text with * \` [ ] or a line break: ${JSON.stringify(n.text.slice(0, 60))}`);
      s += n.text;
    } else if (n.name === 'strong') {
      s += `**${inlineMd(n.children, where)}**`;
    } else if (n.name === 'em') {
      s += `*${inlineMd(n.children, where)}*`;
    } else if (n.name === 'a') {
      const href = n.attrs.href ?? '';
      if (!linkable(href)) throw new Error(`${where}: news Markdown cannot write the link ${JSON.stringify(href)}`);
      s += `[${inlineMd(n.children, where)}](${href})`;
    } else {
      throw new Error(`${where}: <${n.name}> inside a block`);
    }
  }
  return s;
}

/** A body as news Markdown: one block per top-level element, a blank line between blocks, no final newline. */
function toMarkdown(slug, bodyHtml, pictureIdBySrc) {
  const blocks = [];
  for (const n of parseHtml(bodyHtml)) {
    if (n.type === 'text') {
      if (!/^\n+$/.test(n.text)) throw new Error(`${slug}: text outside a block: ${JSON.stringify(n.text.slice(0, 60))}`);
      continue;
    }
    const where = `${slug}: block ${blocks.length + 1} <${n.name}>`;
    switch (n.name) {
      case 'p':
        blocks.push(inlineMd(n.children, where));
        break;
      case 'h2':
      case 'h3':
        blocks.push(`${n.name === 'h2' ? '##' : '###'} ${inlineMd(n.children, where)}`);
        break;
      case 'ul':
      case 'ol': {
        const items = [];
        for (const li of n.children) {
          if (blank(li)) continue;
          if (li.type !== 'el' || li.name !== 'li') throw new Error(`${where}: holds ${li.type === 'text' ? 'text' : `<${li.name}>`}`);
          items.push(`${n.name === 'ul' ? '-' : `${items.length + 1}.`} ${inlineMd(li.children, where)}`);
        }
        blocks.push(items.join('\n'));
        break;
      }
      case 'figure': {
        const kids = n.children.filter((c) => !blank(c));
        const img = kids[0];
        if (kids.length !== 1 || img.type !== 'el' || img.name !== 'img') throw new Error(`${where}: is not one <img>`);
        const alt = img.attrs.alt ?? '';
        if (/[\]\n]/.test(alt)) throw new Error(`${where}: alt with ] or a line break: ${JSON.stringify(alt)}`);
        blocks.push(`![${alt}](image:${pictureIdBySrc.get(img.attrs.src)})`);
        break;
      }
      case 'pre': {
        if (n.children.some((c) => c.type !== 'text')) throw new Error(`${where}: holds markup`);
        const text = n.children.map((c) => c.text).join('');
        if (text.split('\n').some((l) => l.replace(/^[ \t]+|[ \t]+$/g, '') === '```')) throw new Error(`${where}: a line would end the fence`);
        blocks.push(`\`\`\`\n${text}\n\`\`\``);
        break;
      }
      default:
        throw new Error(`${where}: not a news Markdown block`);
    }
  }
  return blocks.join('\n\n');
}

/** Every <img> under nodes, in document order. */
function imgs(nodes, out = []) {
  for (const n of nodes) {
    if (n.type !== 'el') continue;
    if (n.name === 'img') out.push(n);
    else imgs(n.children, out);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The recovered posts, keyed by the content slug their old address leads to
// ---------------------------------------------------------------------------------------------------------------

/**
 * The content slug of a recovered post, from its old address: the address itself, or where the guard map of
 * src/content/redirects.json sends it (the two Cyrillic addresses go to /bg/<slug>/). It must agree with the slug
 * the importer gave the post (its own, or its override). Null when the address is not a post's.
 */
function contentSlug(r, guard) {
  const old = decodeURIComponent(new URL(r.url).pathname);
  const m = /^(?:\/(?:en|fr|de|uk|it|es|bg))?\/([a-z0-9-]+)\/$/.exec(guard[old] ?? old);
  if (!m) return null;
  const imported = SLUG_OVERRIDES[r.file_slug ?? r.slug] ?? r.slug;
  if (imported !== m[1]) throw new Error(`recovered post ${r.file_slug}: its address leads to /${m[1]}/ but it was imported as ${imported}`);
  return m[1];
}

function recoveredPosts() {
  const guard = readJson(join(ROOT, 'src/content/redirects.json')).guard;
  const bySlug = new Map();
  for (const f of readdirSync(RECOVERED).filter((f) => f.endsWith('.json') && f !== 'index.json').sort()) {
    const r = readJson(join(RECOVERED, f));
    const slug = contentSlug(r, guard);
    if (!slug) continue;
    if (bySlug.has(slug)) throw new Error(`two recovered posts lead to /${slug}/: ${bySlug.get(slug).file_slug} and ${r.file_slug}`);
    bySlug.set(slug, r);
  }
  return bySlug;
}

// ---------------------------------------------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------------------------------------------

const recovered = recoveredPosts();
const posts = readOriginals().map(({ file, slug, text, data, error }) => {
  if (error) throw new Error(`content/news/${file}: ${error}`);
  const unknown = Object.keys(data).filter((k) => !ORIGINAL_KEYS.includes(k));
  if (unknown.length) throw new Error(`content/news/${file}: unknown keys ${unknown.join(', ')}`);
  if (data.slug !== slug) throw new Error(`content/news/${file}: slug is ${JSON.stringify(data.slug)}`);
  if (typeof data.bodyHtml !== 'string' || !Array.isArray(data.attachments)) throw new Error(`content/news/${file}: no bodyHtml or attachments`);
  if (data.image !== null && !(typeof data.image === 'string' && positive(data.imageW) && positive(data.imageH))) {
    throw new Error(`content/news/${file}: image must be null, or a path with imageW and imageH`);
  }
  const r = recovered.get(slug);
  if (!r) throw new Error(`content/news/${file}: no recovered post has the address /${slug}/`);
  const at = new Date(r.date_published_raw);
  if (Number.isNaN(at.getTime()) || at.getUTCMilliseconds()) throw new Error(`${slug}: date_published_raw ${r.date_published_raw}`);
  const publishedAt = at.toISOString().replace(/\.000Z$/, 'Z');
  if (publishedAt.slice(0, 10) !== data.date) throw new Error(`${slug}: published ${publishedAt}, but date is ${data.date}`);
  const wpId = Number(r.post_id);
  if (!positive(wpId)) throw new Error(`${slug}: post_id ${r.post_id}`);
  return { file, slug, text, old: data, publishedAt, wpId };
});
if (posts.length !== recovered.size) {
  const unused = [...recovered.keys()].filter((s) => !posts.some((p) => p.slug === s));
  console.log(`Recovered posts that are not in content/news (left out at import): ${unused.join(', ')}`);
}

// Oldest first: publish time, then the WordPress post id (software-engineer and software-engineer-2 share a minute).
posts.sort((a, b) => (a.publishedAt < b.publishedAt ? -1 : a.publishedAt > b.publishedAt ? 1 : a.wpId - b.wpId));

let nextPicture = 1;
let nextAttachment = 1;
const conflicts = [];
for (const [i, p] of posts.entries()) {
  const o = p.old;
  const pictures = [];
  const pictureIdBySrc = new Map();
  const addPicture = (src, width, height) => {
    if (!src.startsWith(`/files/news/${p.slug}/`)) throw new Error(`${p.slug}: picture outside /files/news/${p.slug}/: ${src}`);
    if (pictureIdBySrc.has(src)) throw new Error(`${p.slug}: picture ${src} appears twice`);
    if (!positive(width) || !positive(height)) throw new Error(`${p.slug}: picture ${src} is ${width}×${height}`);
    const id = nextPicture++;
    pictures.push({ id, src, width, height });
    pictureIdBySrc.set(src, id);
    return id;
  };
  const cover = o.image === null ? null : addPicture(o.image, o.imageW, o.imageH);
  for (const img of imgs(parseHtml(o.bodyHtml))) addPicture(img.attrs.src ?? '', attrInt(img.attrs.width), attrInt(img.attrs.height));
  const next = canonicalOriginal({
    ...o,
    id: i + 1,
    publishedAt: p.publishedAt,
    wpId: p.wpId,
    official: OFFICIAL.has(p.slug),
    cover,
    pictures,
    body: toMarkdown(p.slug, o.bodyHtml, pictureIdBySrc),
    attachments: o.attachments.map((a) => ({ id: nextAttachment++, label: a.label, href: a.href, bytes: a.bytes })),
  });

  const same = bodyEquivalent(next);
  if (!same.equal) throw new Error(`${p.slug}: the Markdown body does not render back to bodyHtml at ${same.difference}`);
  for (const key of ['id', 'publishedAt', 'wpId', 'official', 'cover', 'pictures', 'body']) {
    if (o[key] !== undefined && JSON.stringify(o[key]) !== JSON.stringify(next[key])) conflicts.push(`${p.file}: ${key} would change`);
  }
  if (o.attachments.some((a, k) => a.id !== undefined && a.id !== next.attachments[k].id)) conflicts.push(`${p.file}: attachment ids would change`);
  p.next = next;
}
if (conflicts.length && !FORCE) {
  for (const c of conflicts) console.error(`  ✗ ${c}`);
  console.error(`convert-news: ${conflicts.length} value(s) already in content/news differ from the conversion; nothing written. Run with --force to replace them.`);
  process.exit(1);
}

let changed = 0;
for (const { file, text, next: n } of posts) {
  const pictures = n.pictures.map((x) => x.id).join(',') || '-';
  const attachments = n.attachments.length ? `${n.attachments[0].id}-${n.attachments.at(-1).id}` : '-';
  console.log(`  ${String(n.id).padStart(2)}  ${n.publishedAt}  wp ${n.wpId}  ${n.lang}  ${n.official ? 'official' : '        '}  pictures ${pictures}  attachments ${attachments}  ${n.slug}`);
  const out = jsonText(n);
  if (out === text) continue;
  writeFileSync(join(NEWS_DIR, file), out);
  changed++;
}
console.log(`convert-news: ${posts.length} posts, ${nextPicture - 1} pictures, ${nextAttachment - 1} attachments; every body renders back to bodyHtml; ${changed} file(s) changed`);
