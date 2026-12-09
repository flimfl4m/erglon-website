// Imports the recovered erglon.com news posts.
//
// Reads   SOURCE/recovered/news/<file>.json (+ files/<post>/…), the Phase 2 recovery of every live post.
// Writes  content/news/<slug>.json          one post per file, as recovered: title, date, excerpt, bodyHtml, …
//         public/files/news/<slug>/…        cover.webp, body images (WebP) and the post's attachments
//   node scripts/import-news.mjs            (ERGLON_SOURCE=/other/folder overrides SOURCE)
//
// Frozen. The import ran once. scripts/convert-news.mjs then gave every post its
// ids and a body in news Markdown, and the posts were translated into content/news/<slug>.<lang>.json; those files
// are the seed of the news tables. A run deletes every .json file in content/news and rewrites public/files/news,
// so it stops before deleting anything while content/news holds a converted post or a translation.
//
// The Bulgarian posts are EU-funding publicity (BG16RFPR001-1.001-0317-C01, BG16RFOP002-1.005-0264-C01,
// BG16RFOP002-2.073-7608-C01). Their text, like the English posts' text, is never reworded, translated,
// summarised or corrected here: the script only changes markup, link targets and image/file addresses.
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BLOCK_LEVEL, parseHtml, serialize, squash, textOf } from './lib/html.mjs';
import { ORIGINAL_RE, TRANSLATION_RE } from './lib/news.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = process.env.ERGLON_SOURCE ?? 'source';
const NEWS_SRC = join(SOURCE, 'recovered/news');
const OUT_POSTS = join(ROOT, 'content/news');
const OUT_FILES = join(ROOT, 'public/files/news');
const STAGING = join(OUT_POSTS, '.staging'); // built here, moved to OUT_FILES only when every post succeeded
const PUBLIC_BASE = '/files/news';

const IMAGE = { maxWidth: 1200, quality: 78 };
const EXCERPT_MAX = 220;

// ---------------------------------------------------------------------------------------------------------------
// Editorial decisions
// ---------------------------------------------------------------------------------------------------------------

/** Posts left out, by recovered file slug. Both old addresses become stubs to "/". */
const DROP = {
  'hello-world': 'WordPress default post (ID 1) with a replaced title and an empty body',
  'post-01': 'title-only placeholder ("AEMC Technology reps …"), empty body, stale AEMC content',
};
/** Any other post is dropped when its body has no real content. */
const MIN_BODY_TEXT = 40;

/** The two posts whose old addresses were Cyrillic (keyed by the recovered file slug). */
const SLUG_OVERRIDES = {
  'erglon-group-ltd-shte-uchastva-v-prestizhniya-amcham-ausa-defense-forum': 'erglon-group-ltd-amcham-ausa-defense-forum',
  'thruezhision-positions': 'thruvision-positions',
};

/**
 * Page descriptions written by hand (Phase 10.1) for the notices whose excerpts are the same as other posts': three
 * job adverts for one project and two pairs of republished procurement notices. Keyed by post slug. They go into the
 * post's page head only; the notice text is untouched.
 */
const DESCRIPTIONS_FILE = join(ROOT, 'content/news-descriptions.json');

/** Top-level names the site uses itself: a post slug must never take one. */
const RESERVED = new Set(JSON.parse(readFileSync(join(ROOT, 'src/content/reserved.json'), 'utf8')).top);
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FILE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*\.[a-z0-9]+$/;

// Pack assets are named after the first 16 hex digits of their SHA-256, so hashing a recovered image tells which
// row it is, whatever its file name.
const PACK_IDS = {
  '17c17fe98544f6f4': 'A2588', 'b353fe85eebfea82': 'A2589', '12663e701ef2e634': 'A2590', 'de78cc71e6e8cdae': 'A2591',
  '3bee9879a1b7bfc3': 'A2592', 'a5ae4ee6c7f72744': 'A2593', '7c5c9844c133bab9': 'A2594', '6e6d0707398edb4a': 'A2595',
  '75436504674b39c7': 'A2596', '8d2a1f9811776806': 'A2597', 'dcff080729e2edae': 'A2598', 'eca5efead83b38f8': 'A2599',
  'da8d2e9b1f857219': 'A2600', '3fc126220d6dc90c': 'A2601', '71597bd669b938af': 'A2566',
};
/** Generic stock photos on job adverts: no cover, the site draws a date plate instead. */
const STOCK = new Set(['A2595', 'A2598', 'A2599', 'A2600']);

/** Alt text, in the post's language, written from what each picture shows. Keyed by SHA-256 prefix. */
const ALT = {
  // covers
  '17c17fe98544f6f4': { en: 'A thermal camera core marked “1280 PRO” on a workbench, with a holographic outline of a soldier in a wireframe box rising from it' },
  'b353fe85eebfea82': { bg: 'Плакат за участието на Erglon Group LTD в AmCham AUSA Defense Forum: войник, термални камерни модули и емблемите на AmCham Bulgaria, AUSA, U.S. Commercial Service и U.S. Chamber of Commerce' },
  '12663e701ef2e634': { en: 'ERGLON GROUP exhibition stand with thermal camera cores on display and a screen showing a thermal image of people, with the text “Erglon Group LTD is coming to Drone Security Expo in Krakow, October 7–8, 2026”' },
  'de78cc71e6e8cdae': { bg: 'Термална камера, сензори и електронни модули върху мъхест дънер в гората и лаптоп с термално изображение на дива свиня в програмата ThruVision 1280' },
  '3bee9879a1b7bfc3': { bg: 'Пушка с термален мерник ThruVision 1280, оптични лещи и термален бинокъл върху мъхест дънер в гората, с термално изображение на елен и надпис „Европейски фонд за регионално развитие“' },
  'a5ae4ee6c7f72744': { bg: 'Светещ триизмерен мрежов модел на дива свиня в мъглива гора, с логото на irARM' },
  '7c5c9844c133bab9': { bg: 'Ръце, които пишат програмен код на лаптоп, до смартфон, документи и химикалки, с логото на ERGLON GROUP' },
  '75436504674b39c7': { bg: 'Инженер разглежда технически чертежи на монитор в производствен цех, с логото на ERGLON GROUP' },
  '8d2a1f9811776806': { bg: 'Флагът на Европейския съюз с надпис „Съфинансирано от Европейския съюз“ и логото на програма „Конкурентоспособност и иновации в предприятията“' },
  '3fc126220d6dc90c': { bg: 'Флагът на Европейския съюз с надпис „Европейски съюз, Европейски фонд за регионално развитие“ и логото на Оперативна програма „Иновации и конкурентоспособност“' },
  // body images of "The Evolution of Compact Thermal Cores…" (their live alt was empty)
  'edbfbc5a8c4135a9': { en: 'High-contrast, edge-processed rendering of a town seen from a balcony: apartment blocks, a long avenue and hills under a cloudy sky' },
  '4e788599ac2e08bc': { en: 'Visible-light photo of the same town view: apartment blocks, a long avenue and wooded hills under a cloudy sky' },
  'a6b46388fbfb86a1': { en: 'Monitor with four views of the same alley and an armed figure in a window: LWIR (Long-Wave Infrared), SWIR (Short-Wave Infrared), Visible Low-Light and Embedded Fusion, the last marked “Armed Threat - 98% Confidence”' },
  '71597bd669b938af': { en: 'Functional block diagram of a system-on-chip: CPU, AI, vision, video and security subsystems, memory and peripheral interfaces, linked by a NOC bus' },
};

// The old addresses, for links inside post bodies. Old post addresses are added from the recovered posts at run time.
const SITE_HOSTS = new Set(['erglon.com', 'www.erglon.com']);
const STUBS = {
  '/shop/': '/products/', '/cart/': '/products/', '/checkout/': '/products/',
  '/my-account/': '/contact-us/', '/my-account-2/': '/contact-us/', '/login/': '/contact-us/',
  '/registration/': '/contact-us/', '/lost-password/': '/contact-us/',
  '/product-category/thermal-cores-and-components/': '/products/#thermal-cores',
  '/product-category/procesors/': '/products/#edge-ai-processors',
  '/product-category/next-level-media-processors/': '/products/#edge-ai-processors',
  '/product-category/oled-displays/': '/products/#microdisplays',
  '/product-category/flcos/': '/products/#microdisplays',
  '/product-category/software/': '/products/',
  '/product/truvision-320-specification/': '/product/truvision-320/#downloads',
  '/product/truvision-640-user-manual/': '/product/truvision-640/#downloads',
  '/product/truvision-640-pro-user-manual/': '/product/truvision-640-pro/#downloads',
  '/product/truvision-640-pro-utility-manual/': '/product/truvision-640-pro/#downloads',
  '/product/truvision-1280-specification/': '/product/truvision-1280-pro-max/#downloads',
  '/product/truvisionpro_setup_1-1-2-2/': '/product/truvision-640-pro/#downloads',
  '/category/blog/': '/news/', '/category/uncategorized/': '/news/',
  '/global-styles/': '/', '/sample-page/': '/', '/hello-world/': '/', '/post-01/': '/',
};
/** Old category anchors on /products/ → the new category slugs. */
const PRODUCT_ANCHORS = {
  'thermal-cores-and-components': 'thermal-cores',
  'procesors': 'edge-ai-processors',
  'next-level-media-processors': 'edge-ai-processors',
  'oled-displays': 'microdisplays',
  'flcos': 'microdisplays',
};

// ---------------------------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------------------------

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
/** Page descriptions by post slug (see DESCRIPTIONS_FILE). */
const DESCRIPTIONS = existsSync(DESCRIPTIONS_FILE) ? readJson(DESCRIPTIONS_FILE) : {};
const sha16 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16);
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
const mb = (n) => `${(n / 1048576).toFixed(2)} MB`;

const BG_LATIN = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n',
  о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sht', ъ: 'a',
  ь: 'y', ю: 'yu', я: 'ya', ё: 'yo', ы: 'y', э: 'e', є: 'ye', і: 'i', ї: 'yi', ґ: 'g',
};

/** ASCII, lowercase, hyphenated file name that keeps its extension: "Prilojenie-3.2_Oferta.doc" → "prilojenie-3-2-oferta.doc". */
function asciiFileName(name) {
  const ext = extname(name).toLowerCase().replace(/[^.a-z0-9]/g, '');
  const stem = name.slice(0, name.length - extname(name).length);
  const latin = [...stem.toLowerCase()].map((ch) => BG_LATIN[ch] ?? ch).join('');
  const slug = latin.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `${slug || 'file'}${ext}`;
}

/** Keeps file names unique inside one post folder. */
function uniqueName(name, used) {
  const ext = extname(name);
  const stem = ext ? name.slice(0, -ext.length) : name;
  let out = name;
  for (let i = 2; used.has(out); i++) out = `${stem}-${i}${ext}`;
  used.add(out);
  return out;
}

const SIGNATURES = { '.pdf': '25504446', '.doc': 'd0cf11e0', '.xls': 'd0cf11e0', '.docx': '504b0304', '.xlsx': '504b0304', '.zip': '504b0304' };
function signatureOk(file) {
  const want = SIGNATURES[extname(file).toLowerCase()];
  return !want || readFileSync(file).subarray(0, 4).toString('hex') === want;
}

function normUrl(u) {
  try {
    return new URL(u, 'https://erglon.com/').href;
  } catch {
    return u;
  }
}
function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The allow-list sanitizer
// ---------------------------------------------------------------------------------------------------------------

const KEEP = new Set(['p', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'a', 'img', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'br', 'blockquote']);
const RENAME = { h1: 'h2', h5: 'h4', h6: 'h4' };
/** Dropped together with everything inside them. */
const DROP_ALL = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'noscript', 'template', 'svg', 'math',
  'video', 'audio', 'canvas', 'map', 'form', 'input', 'button', 'select', 'textarea', 'label', 'head', 'title', 'meta',
  'link', 'base', 'source', 'track', 'param', 'hr',
]);
const TRIM_BLOCKS = new Set(['p', 'h2', 'h3', 'h4', 'li', 'figcaption', 'blockquote', 'td', 'th']);
const HEADINGS = new Set(['h2', 'h3', 'h4']);
const INLINE = new Set(['strong', 'b', 'em', 'i', 'a']);
/** Containers whose whitespace-only text children are noise. */
const CONTAINERS = new Set(['ul', 'ol', 'table', 'thead', 'tbody', 'tr', 'figure']);
const SHORTCODE_PAIRS = /\[(embed|video|audio|caption)\b[^\]]*\][\s\S]*?\[\/\1\]/gi;
const SHORTCODES = /\[\/?(?:caption|gallery|embed|video|audio|playlist|contact-form-7|contact-form|wpforms|elementor-template|vc_[a-z_]+|et_pb_[a-z_]+|fusion_[a-z_]+)\b[^\]]*\]/gi;

const isWhitespace = (n) => n.type === 'text' && !/[^\s\u00a0]/.test(n.text);
const hasImg = (n) => n.type === 'el' && (n.name === 'img' || n.children.some(hasImg));
const isEmpty = (n) => n.type === 'el' && n.name !== 'br' && n.name !== 'img' && !hasImg(n) && !/[^\s\u00a0]/.test(textOf(n.children));

/** Removes leading (or trailing) whitespace and <br> from a block, reaching into inline wrappers. */
function trimEdge(el, atStart) {
  for (;;) {
    const kids = el.children;
    if (!kids.length) return;
    const i = atStart ? 0 : kids.length - 1;
    const k = kids[i];
    if (k.type === 'text') {
      k.text = atStart ? k.text.replace(/^[\s\u00a0]+/, '') : k.text.replace(/[\s\u00a0]+$/, '');
      if (k.text) return;
      kids.splice(i, 1);
    } else if (k.name === 'br') {
      kids.splice(i, 1);
    } else if (INLINE.has(k.name)) {
      trimEdge(k, atStart);
      if (isEmpty(k)) kids.splice(i, 1);
      else return;
    } else return;
  }
}

/** "<p>A<br><br>B</p>" is two paragraphs. */
function splitParagraph(p) {
  const parts = [[]];
  const kids = p.children;
  for (let i = 0; i < kids.length; i++) {
    if (kids[i].type === 'el' && kids[i].name === 'br') {
      let j = i + 1;
      while (j < kids.length && isWhitespace(kids[j])) j++;
      if (j < kids.length && kids[j].type === 'el' && kids[j].name === 'br') {
        while (j < kids.length && (isWhitespace(kids[j]) || (kids[j].type === 'el' && kids[j].name === 'br'))) j++;
        parts.push([]);
        i = j - 1;
        continue;
      }
    }
    parts.at(-1).push(kids[i]);
  }
  return parts
    .map((children) => {
      const q = { type: 'el', name: 'p', attrs: {}, children };
      trimEdge(q, true);
      trimEdge(q, false);
      return q;
    })
    .filter((q) => !isEmpty(q));
}

/** Merges adjacent lists of the same kind (WordPress often writes one <ul> per item) and drops container noise. */
function tidy(nodes, parentName) {
  const out = [];
  for (const n of nodes) {
    if (isWhitespace(n) && (parentName === 'root' || CONTAINERS.has(parentName))) continue;
    const prev = out.at(-1);
    if (n.type === 'el' && (n.name === 'ul' || n.name === 'ol') && prev?.type === 'el' && prev.name === n.name) {
      prev.children.push(...n.children);
      continue;
    }
    out.push(n);
  }
  return out;
}

/**
 * A <pre> block (the English post's text diagrams) stays preformatted, exactly as
 * recovered: its text only, every line and space kept, <code> and any other markup inside dropped. It can scroll
 * sideways on a phone, so it takes the keyboard focus (tabindex 0) to be scrolled without a mouse.
 */
function preBlock(pre) {
  const lines = textOf(pre.children).replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n').map((l) => l.trimEnd());
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  return { type: 'el', name: 'pre', attrs: { tabindex: '0' }, children: [{ type: 'text', text: lines.join('\n') }] };
}

/**
 * Cleans nodes against the allow-list. ctx: { mapLink(href) → {href, rel?} | {upload: url} | null,
 * image(src) → img attrs | null, note(msg) }.
 */
function clean(nodes, ctx, parentName = 'root') {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text') {
      const text = n.text.replace(SHORTCODE_PAIRS, '').replace(SHORTCODES, '').replace(/[\t\n\r ]+/g, ' ');
      if (text) out.push({ type: 'text', text });
      continue;
    }
    const name = RENAME[n.name] ?? n.name;
    if (name !== n.name) ctx.note(`<${n.name}> written as <${name}>`);
    if (DROP_ALL.has(name)) {
      ctx.note(`dropped <${name}>${n.attrs.title ? ` "${n.attrs.title}"` : ''}${n.attrs.src ? ` (src ${n.attrs.src.slice(0, 40)}…)` : ''}`);
      continue;
    }
    if (name === 'pre') {
      ctx.counts.pre = (ctx.counts.pre ?? 0) + 1;
      out.push(preBlock(n));
      continue;
    }
    const children = clean(n.children, ctx, name);
    if (!KEEP.has(name)) {
      out.push(...children); // div, span, code, section … : keep the content, lose the tag
      continue;
    }
    const el = { type: 'el', name, attrs: {}, children };

    if (name === 'img') {
      const attrs = ctx.image(n.attrs.src ?? '', n.attrs.alt ?? '');
      if (!attrs) continue;
      el.attrs = attrs;
      out.push(el);
      continue;
    }
    if (name === 'br') {
      out.push(el);
      continue;
    }
    if (name === 'a') {
      const onlyImage = children.filter((c) => !isWhitespace(c)).length === 1 && children.some((c) => c.type === 'el' && c.name === 'img');
      const target = n.attrs.href ? ctx.mapLink(n.attrs.href.trim()) : null;
      if (!target || target.upload) {
        // No usable target, or a lightbox link to an image upload around the image itself: keep the content only.
        if (target?.upload && onlyImage) ctx.counts.lightbox = (ctx.counts.lightbox ?? 0) + 1;
        else if (target?.upload) ctx.note(`unlinked ${target.upload} (not a recovered attachment)`);
        out.push(...children);
        continue;
      }
      el.attrs = target.rel ? { href: target.href, rel: target.rel } : { href: target.href };
    }

    if (TRIM_BLOCKS.has(name)) {
      trimEdge(el, true);
      trimEdge(el, false);
    }
    if (HEADINGS.has(name) && el.children.length === 1 && el.children[0].type === 'el' && ['strong', 'b'].includes(el.children[0].name)) {
      el.children = el.children[0].children; // a heading is bold already
    }
    if (isEmpty(el)) continue;
    if (name === 'p') {
      const parts = splitParagraph(el);
      if (parts.length > 1) ctx.counts.split = (ctx.counts.split ?? 0) + 1;
      out.push(...parts);
      continue;
    }
    out.push(el);
  }
  return tidy(out, parentName);
}

// ---------------------------------------------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------------------------------------------

async function toWebp(src, dest) {
  const info = await sharp(src)
    .rotate()
    .resize({ width: IMAGE.maxWidth, withoutEnlargement: true })
    .webp({ quality: IMAGE.quality })
    .toFile(dest);
  return { width: info.width, height: info.height, bytes: info.size };
}

/** "…/Legacy-vs.-Modern-Resolution-Scaling-1-1024x538.webp" → "legacy-vs-modern-resolution-scaling-1.webp". */
function imageName(url) {
  const file = safeDecode(basename(new URL(url).pathname)).replace(/(\.[a-z]+)+$/i, '');
  return asciiFileName(`${file.replace(/-\d+x\d+$/, '').replace(/-scaled$/, '')}.webp`);
}

// ---------------------------------------------------------------------------------------------------------------
// One post
// ---------------------------------------------------------------------------------------------------------------

async function importPost(p, slug, slugMap, report) {
  const notes = [];
  const note = (msg) => notes.push(msg);
  const counts = {};
  const dir = join(STAGING, slug);
  mkdirSync(dir, { recursive: true });
  const used = new Set();
  const local = (rel) => join(NEWS_SRC, rel);

  // Cover
  let cover = null;
  let coverId = null;
  if (p.featured_image_local && existsSync(local(p.featured_image_local))) {
    const file = local(p.featured_image_local);
    coverId = sha16(file);
    const packId = PACK_IDS[coverId];
    if (packId && STOCK.has(packId)) {
      note(`cover is generic stock photo ${packId}: image null (date plate)`);
    } else {
      used.add('cover.webp');
      const out = await toWebp(file, join(dir, 'cover.webp'));
      const alt = ALT[coverId]?.[p.lang];
      if (!alt) note(`WARNING no ${p.lang} alt text for cover ${coverId}`);
      cover = { src: `${PUBLIC_BASE}/${slug}/cover.webp`, alt: alt ?? '', ...out, packId };
      report.images.push(out.bytes);
    }
  } else {
    note('no featured image recovered: image null (date plate)');
  }

  // Attachments, in the order the post lists them
  const attachments = [];
  const attachmentByUrl = new Map();
  for (const a of p.attachments ?? []) {
    if (attachmentByUrl.has(normUrl(a.url))) continue;
    const src = local(a.local);
    if (!existsSync(src)) throw new Error(`${slug}: attachment missing on disk: ${a.local}`);
    if (!signatureOk(src)) throw new Error(`${slug}: ${a.local} is not a real ${extname(src)} file`);
    const name = uniqueName(asciiFileName(basename(a.local)), used);
    copyFileSync(src, join(dir, name));
    const bytes = statSync(src).size;
    if (a.bytes && a.bytes !== bytes) note(`WARNING ${name}: ${bytes} bytes on disk, ${a.bytes} recorded`);
    const entry = { label: squash(a.label), href: `${PUBLIC_BASE}/${slug}/${name}`, bytes };
    attachments.push(entry);
    attachmentByUrl.set(normUrl(a.url), entry);
    report.attachments.push({ slug, name, bytes, label: entry.label });
  }

  // Body images: resolved while cleaning, converted afterwards
  const imageJobs = [];
  const imageById = new Map();
  const imageFor = (src, liveAlt) => {
    const rec = (p.images ?? []).find((im) => [im.url, im.link_url, im.srcset_largest?.url].filter(Boolean).map(normUrl).includes(normUrl(src)));
    if (!rec) {
      note(`WARNING dropped body image not in the recovery: ${src}`);
      return null;
    }
    const srcFile = rec.link_local && existsSync(local(rec.link_local)) ? local(rec.link_local) : local(rec.local);
    if (!existsSync(srcFile)) throw new Error(`${slug}: body image missing on disk: ${rec.local}`);
    const id = sha16(srcFile);
    if (PACK_IDS[id] && STOCK.has(PACK_IDS[id])) note(`WARNING body image is stock photo ${PACK_IDS[id]}`);
    let attrs = imageById.get(id);
    if (!attrs) {
      const name = uniqueName(imageName(rec.link_url ?? rec.srcset_largest?.url ?? rec.url), used);
      const alt = ALT[id]?.[p.lang];
      if (!alt) note(`WARNING no ${p.lang} alt text for body image ${id}; live alt "${liveAlt}" kept`);
      if (alt && liveAlt && alt !== liveAlt) note(`body image alt "${liveAlt}" replaced by a ${p.lang} description`);
      attrs = { src: `${PUBLIC_BASE}/${slug}/${name}`, alt: alt ?? liveAlt, width: '', height: '', _id: id };
      imageById.set(id, attrs);
      imageJobs.push({ srcFile, dest: join(dir, name), attrs });
    }
    return { ...attrs, _shared: attrs };
  };

  const mapLink = (href) => {
    if (/^(javascript|vbscript|data):/i.test(href) || href.startsWith('#')) return null;
    let u;
    try {
      u = new URL(href, 'https://erglon.com/');
    } catch {
      return null;
    }
    if (u.protocol === 'mailto:' || u.protocol === 'tel:') return { href };
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (!SITE_HOSTS.has(u.hostname)) return { href, rel: 'noopener noreferrer' }; // external: left as it is
    if (u.pathname.startsWith('/wp-content/')) {
      const att = attachmentByUrl.get(normUrl(u.href));
      return att ? { href: att.href } : { upload: safeDecode(u.pathname) };
    }
    let path = safeDecode(u.pathname);
    if (!path.endsWith('/') && !/\.[a-z0-9]+$/i.test(path)) path += '/';
    let hash = u.hash ? safeDecode(u.hash.slice(1)) : '';
    if (STUBS[path]) {
      const [p2, h2] = STUBS[path].split('#');
      path = p2;
      hash = h2 ?? hash;
    } else if (slugMap.has(path)) {
      path = slugMap.get(path);
    }
    if (path === '/products/' && PRODUCT_ANCHORS[hash]) hash = PRODUCT_ANCHORS[hash];
    const out = `${path}${u.search}${hash ? `#${hash}` : ''}`;
    if (out !== href) note(`link ${href} → ${out}`);
    return { href: out };
  };

  const ctx = { mapLink, image: imageFor, note, counts };
  let body = clean(parseHtml(p.body_html ?? ''), ctx);

  // Don't repeat the title or the cover at the top of the body.
  const titleKey = squash(p.title).toLowerCase().replace(/[.:]+$/, '');
  const first = body[0];
  if (first?.type === 'el' && (HEADINGS.has(first.name) || first.name === 'p') && squash(textOf(first.children)).toLowerCase().replace(/[.:]+$/, '') === titleKey) {
    note('removed the title repeated at the top of the body');
    body = body.slice(1);
  }
  const lead = body[0];
  const leadImg = lead?.type === 'el' && (lead.name === 'img' ? lead : lead.name === 'figure' ? lead.children.find((c) => c.type === 'el' && c.name === 'img') : null);
  if (leadImg && cover && leadImg.attrs._id === coverId) {
    note('removed the cover repeated at the top of the body');
    body = body.slice(1);
  }

  // Convert the body images that survived, then fix their attributes.
  const kept = new Set();
  const collect = (nodes) => nodes.forEach((n) => n.type === 'el' && (n.name === 'img' ? kept.add(n.attrs._shared) : collect(n.children)));
  collect(body);
  for (const job of imageJobs) {
    if (!kept.has(job.attrs)) continue;
    const out = await toWebp(job.srcFile, job.dest);
    job.attrs.width = String(out.width);
    job.attrs.height = String(out.height);
    report.images.push(out.bytes);
  }
  const finish = (nodes) =>
    nodes.forEach((n) => {
      if (n.type !== 'el') return;
      if (n.name === 'img') {
        const a = n.attrs._shared;
        n.attrs = { src: a.src, alt: a.alt, width: a.width, height: a.height };
      } else finish(n.children);
    });
  finish(body);
  // One top-level block per line (a newline between two blocks is not rendered).
  const isBlock = (n) => n?.type === 'el' && BLOCK_LEVEL.has(n.name);
  const bodyHtml = body.map((n, i) => (i && isBlock(n) && isBlock(body[i - 1]) ? '\n' : '') + serialize([n])).join('');
  const bodyText = squash(textOf(body));

  if (counts.pre) note(`${counts.pre} <pre> block(s) kept as preformatted text`);
  if (counts.lightbox) note(`${counts.lightbox} image lightbox link(s) removed (the image is shipped once, ≤${IMAGE.maxWidth} px)`);
  if (counts.split) note(`${counts.split} paragraph(s) split at a double <br>`);

  // Excerpt: the live listing excerpt, verbatim; WordPress cut it inside the body text, so it ends with "…".
  let excerpt = squash(p.excerpt ?? '');
  if (!excerpt) {
    excerpt = bodyText;
    note('no live excerpt: taken from the start of the body');
  }
  let cut = bodyText.length > excerpt.length && bodyText.startsWith(excerpt);
  if (!cut && bodyText.length > excerpt.length && !/[.!?…]$/.test(excerpt)) {
    note('WARNING live excerpt is not the start of the body; treated as cut');
    cut = true;
  }
  if (excerpt.length > EXCERPT_MAX) {
    excerpt = excerpt.slice(0, EXCERPT_MAX - 1);
    excerpt = excerpt.slice(0, Math.max(excerpt.lastIndexOf(' '), 1));
    cut = true;
  }
  if (cut) excerpt = `${excerpt.replace(/[\s,;:–—-]+$/, '')}…`;

  const post = {
    slug,
    title: p.title,
    date: p.date,
    lang: p.lang,
    image: cover ? cover.src : null,
    ...(cover ? { imageAlt: cover.alt, imageW: cover.width, imageH: cover.height } : {}),
    excerpt,
    ...(DESCRIPTIONS[slug] ? { description: DESCRIPTIONS[slug] } : {}),
    bodyHtml,
    attachments,
  };
  return { post, notes, bodyText, cover };
}

// ---------------------------------------------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------------------------------------------

/** Whether content/news holds a converted post (it has a body) or a translation, which a run would delete. */
function frozen() {
  if (!existsSync(OUT_POSTS)) return false;
  return readdirSync(OUT_POSTS).some((f) => TRANSLATION_RE.test(f) || (ORIGINAL_RE.test(f) && Object.hasOwn(readJson(join(OUT_POSTS, f)), 'body')));
}

async function main() {
  if (frozen()) {
    console.error(
      'import-news: content/news holds converted posts (body, ids) or translations; a re-import would delete them. ' +
        'The import is frozen: the news now lives in the database.',
    );
    process.exit(1);
  }
  const index = readJson(join(NEWS_SRC, 'index.json'));
  const posts = index.map((row) => ({ row, p: readJson(join(NEWS_SRC, row.file)) }));
  const report = { kept: [], dropped: [], attachments: [], images: [], notes: [] };

  // Slugs first, so links between posts can be mapped.
  const slugMap = new Map();
  const chosen = [];
  const seen = new Set();
  for (const { p } of posts) {
    const fileSlug = p.file_slug ?? p.slug;
    const textLength = squash(textOf(parseHtml(p.body_html ?? ''))).length;
    let reason = DROP[fileSlug] ?? (p.is_wordpress_sample ? 'WordPress sample post' : null);
    if (!reason && textLength < MIN_BODY_TEXT && !(p.attachments ?? []).length) reason = `no real content (body text ${textLength} characters)`;
    if (reason) {
      report.dropped.push({ slug: fileSlug, title: p.title, reason });
      if (!STUBS[`/${fileSlug}/`]) slugMap.set(`/${safeDecode(p.slug)}/`, '/news/');
      continue;
    }
    const slug = SLUG_OVERRIDES[fileSlug] ?? p.slug;
    if (!SLUG_RE.test(slug)) throw new Error(`slug is not ASCII lowercase-hyphenated: ${slug} (add it to SLUG_OVERRIDES)`);
    if (RESERVED.has(slug)) throw new Error(`slug collides with a site page: ${slug}`);
    if (seen.has(slug)) throw new Error(`duplicate slug: ${slug}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date ?? '')) throw new Error(`${slug}: bad date ${p.date}`);
    if (p.lang !== 'bg' && p.lang !== 'en') throw new Error(`${slug}: unexpected language ${p.lang}`);
    seen.add(slug);
    slugMap.set(`/${safeDecode(p.slug)}/`, `/${slug}/`);
    chosen.push({ p, slug, fileSlug });
  }

  rmSync(STAGING, { recursive: true, force: true });
  mkdirSync(STAGING, { recursive: true });
  const results = [];
  try {
    for (const c of chosen) {
      const r = await importPost(c.p, c.slug, slugMap, report);
      if (c.slug !== c.p.slug) r.notes.unshift(`slug ${c.p.slug} → ${c.slug}`);
      results.push({ ...c, ...r });
    }
    for (const r of results) {
      if (r.bodyText.length < MIN_BODY_TEXT) throw new Error(`${r.slug}: body is empty after cleaning`);
      for (const f of readdirSync(join(STAGING, r.slug))) if (!FILE_RE.test(f)) throw new Error(`${r.slug}: file name is not ASCII: ${f}`);
    }
  } catch (err) {
    rmSync(STAGING, { recursive: true, force: true });
    throw err;
  }

  // Everything is built: replace the old outputs.
  rmSync(OUT_FILES, { recursive: true, force: true });
  mkdirSync(dirname(OUT_FILES), { recursive: true });
  renameSync(STAGING, OUT_FILES);
  for (const f of readdirSync(OUT_POSTS)) if (f.endsWith('.json')) rmSync(join(OUT_POSTS, f));

  // Newest first; posts of the same day in their live order (publish time, then the later post first).
  results.sort(
    (a, b) =>
      (b.p.date_published_raw ?? b.p.date).localeCompare(a.p.date_published_raw ?? a.p.date) ||
      Number(b.p.post_id ?? 0) - Number(a.p.post_id ?? 0) ||
      a.slug.localeCompare(b.slug),
  );
  for (const r of results) writeFileSync(join(OUT_POSTS, `${r.slug}.json`), `${JSON.stringify(r.post, null, 2)}\n`);
  const unused = Object.keys(DESCRIPTIONS).filter((slug) => !results.some((r) => r.slug === slug));
  if (unused.length) throw new Error(`content/news-descriptions.json names posts that were not imported: ${unused.join(', ')}`);

  // Report
  const attBytes = report.attachments.reduce((s, a) => s + a.bytes, 0);
  const imgBytes = report.images.reduce((s, b) => s + b, 0);
  console.log(`Kept ${results.length} posts, dropped ${report.dropped.length}.`);
  for (const d of report.dropped) console.log(`  dropped ${d.slug}: ${d.reason}`);
  console.log('\nPosts, newest first:');
  for (const r of results) {
    const img = r.cover ? `cover ${r.cover.width}×${r.cover.height}${r.cover.packId ? ` ${r.cover.packId}` : ''}` : 'no cover';
    console.log(`  ${r.post.date} ${r.post.lang} /${r.slug}/  [${img}, ${r.post.attachments.length} files]`);
    for (const n of r.notes) console.log(`      - ${n}`);
  }
  console.log(`\nAttachments: ${report.attachments.length} files, ${mb(attBytes)} (${attBytes.toLocaleString('en-US')} bytes)`);
  console.log(`Images: ${report.images.length} WebP files, ${kb(imgBytes)}`);
  const noCover = results.filter((r) => !r.cover).map((r) => r.slug);
  console.log(`Without a cover (date plate): ${noCover.length ? noCover.join(', ') : 'none'}`);
  console.log(`\nWrote ${results.length} files to ${OUT_POSTS} and ${OUT_FILES}`);
  if (results.some((r) => r.notes.some((n) => n.startsWith('WARNING')))) process.exitCode = 2;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
