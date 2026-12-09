// The news editor's helpers: the post's own fields as the Details tab holds them, what news.php answers, and the text
// operations behind "Insert picture". The block grammar is the news Markdown renderer's (src/lib/markdown.ts) and
// NewsAdmin::pictureRefs': lines trimmed of spaces and tabs, a ``` fence closed by ``` alone, a picture line
// ![alt](image:<id>) outside fences. No DOM and no React here, so the unit tests run it in Node.
import type { NewsPost } from '../types';

/** The fields of a post's original, in its original language (news_posts). */
export interface NewsDraft {
  source_lang: string;
  title: string;
  slug: string;
  post_date: string;
  excerpt: string;
  description: string;
  official: boolean;
  body_md: string;
}

/** What news.php answers to every action: the post as stored now and the republish result (null for a draft). */
export interface PostAnswer {
  id: number;
  post: NewsPost;
  publish: unknown;
}

/** A day in the browser's time zone, as YYYY-MM-DD. */
export function localDate(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A new post, written in `source`, dated today. */
export function emptyNewsDraft(source: string, now: Date = new Date()): NewsDraft {
  return { source_lang: source, title: '', slug: '', post_date: localDate(now), excerpt: '', description: '', official: false, body_md: '' };
}

export function toNewsDraft(p: NewsPost): NewsDraft {
  return {
    source_lang: p.source_lang,
    title: p.title,
    slug: p.slug,
    post_date: p.post_date.slice(0, 10),
    excerpt: p.excerpt ?? '',
    description: p.description ?? '',
    official: p.official,
    body_md: p.body_md ?? '',
  };
}

/** The fields create and save send. A saved post keeps its original language: news.php reads source_lang on create only. */
export function toNewsBody(d: NewsDraft): Record<string, unknown> {
  return {
    source_lang: d.source_lang,
    title: d.title,
    slug: d.slug.trim(),
    post_date: d.post_date,
    excerpt: d.excerpt,
    description: d.description,
    official: d.official,
    body_md: d.body_md,
  };
}

/** What moving a post to the Trash does, for the question asked first (the editor, the news list). */
export const NEWS_TRASH_BODY = 'It disappears from the website in every language immediately. You can restore it from the Trash.';
/** The same for a draft, which isn't on the website. */
export const NEWS_TRASH_BODY_DRAFT = 'It is a draft, so the website doesn’t change. You can restore it from the Trash.';

/** Which tab shows an API field error: the cover's on Pictures, the rest on Details. */
export function newsTabOfError(key: string): 'details' | 'pictures' {
  return key === 'cover' || key === 'cover_alt' ? 'pictures' : 'details';
}

/**
 * A news.php answer with the post's new revision on top, as the line of changes reads it (useMediaChanges in
 * Pictures.tsx): the editor's writes then wait for a picture or attachment change still under way, and build on it.
 */
export function withRevision(r: PostAnswer): PostAnswer & { revision: number } {
  return { ...r, revision: r.post.revision };
}

/** The editor's post with the parts a translation or a new cover changes taken from a fresher copy of it. */
export function withStates(p: NewsPost, fresh: NewsPost): NewsPost {
  // The copy may describe another original (it changed meanwhile): its states would be the wrong ones.
  if (fresh.id !== p.id || fresh.source_lang !== p.source_lang) return p;
  const used = new Map(fresh.images.map((i) => [i.id, i.used_in]));
  const labels = new Map(fresh.attachments.map((a) => [a.id, a.label_i18n]));
  return {
    ...p,
    translations: fresh.translations,
    own: fresh.own,
    images: p.images.map((i) => (used.has(i.id) ? { ...i, used_in: used.get(i.id)! } : i)),
    attachments: p.attachments.map((a) => (labels.has(a.id) ? { ...a, label_i18n: labels.get(a.id)! } : a)),
  };
}

/** A line as the grammar reads it: without the spaces and tabs at either end. */
const trimLine = (s: string) => s.replace(/^[ \t]+|[ \t]+$/g, '');
const FENCE_OPEN = /^```[^`]*$/;
const PICTURE = /^!\[[^\]\n]*\]\(image:([1-9][0-9]{0,9})\)$/;

/** The ids of the pictures a body shows, in order of first use: its picture lines outside fences. */
export function pictureRefs(md: string): number[] {
  const ids: number[] = [];
  let fence = false;
  for (const raw of md.replace(/\r\n?/g, '\n').split('\n')) {
    const t = trimLine(raw);
    if (fence) {
      fence = t !== '```';
      continue;
    }
    if (FENCE_OPEN.test(t)) {
      fence = true;
      continue;
    }
    const m = PICTURE.exec(t);
    if (m && !ids.includes(Number(m[1]))) ids.push(Number(m[1]));
  }
  return ids;
}

/** A picture description that fits a picture line: one line, no square brackets ("a [b]" gives "a (b)"). */
export function cleanAlt(s: string): string {
  return s.replace(/[ \t\r\n]+/g, ' ').trim().replace(/\[/g, '(').replace(/\]/g, ')');
}

/**
 * Where a picture line goes for a caret at `at`: the end of the caret's line, or, when the caret is in a ``` fence
 * (its opening and closing lines included), the end of the fence's closing line, or the end of a fence never closed.
 */
function insertionPoint(md: string, at: number): number {
  let start = 0;
  let fence = false;
  let caretInFence = false;
  for (;;) {
    const nl = md.indexOf('\n', start);
    const end = nl === -1 ? md.length : nl;
    const t = trimLine(md.slice(start, end));
    const here = at >= start && at <= end;
    if (fence) {
      if (t === '```') {
        fence = false;
        if (caretInFence || here) return end;
      } else if (here) {
        caretInFence = true;
      }
    } else if (FENCE_OPEN.test(t)) {
      fence = true;
      caretInFence = here;
    } else if (here) {
      return end;
    }
    if (nl === -1) return md.length;
    start = nl + 1;
  }
}

/**
 * The body with a picture line for picture `id` near the caret `pos`: after the caret's line (after the fence when
 * the caret is in one), with one blank line before and after it, so it is a block of its own. `caret` is where the
 * caret goes: right after the line and its line breaks.
 */
export function insertPicture(md: string, pos: number, id: number, alt: string): { md: string; caret: number } {
  const line = `![${cleanAlt(alt)}](image:${id})`;
  const at = insertionPoint(md, Math.min(Math.max(Math.trunc(pos) || 0, 0), md.length));
  const before = md.slice(0, at).replace(/\s+$/, '');
  // Blank lines (spaces and tabs only, too) after the caret's line give way to the one blank line after the picture;
  // so does a rest that is only white space.
  const rest = md.slice(at);
  const after = /^\s*$/.test(rest) ? '' : rest.replace(/^(?:[ \t]*\n)+/, '');
  const head = before ? `${before}\n\n` : '';
  const tail = after ? `\n\n${after}` : '\n';
  return { md: head + line + tail, caret: head.length + line.length + (after ? 2 : 1) };
}
