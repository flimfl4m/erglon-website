import type { CatalogData, NewsData, PostData, ProductData } from './types';
import type { Lang } from './langs';
import { localize } from './paths';
import { POST_SLUG_RE } from './postSlug';

export class NotFoundError extends Error {
  constructor() {
    super('not_found');
  }
}

export class RedirectError extends Error {
  to: string;
  constructor(to: string) {
    super('redirect');
    this.to = to;
  }
}

/** The server can't answer now (database down, network, timeout, an answer of the wrong shape): not a missing page. */
export class UnavailableError extends Error {
  constructor(why: string) {
    super('unavailable: ' + why);
  }
}

type Embedded =
  | (Partial<ProductData> & { kind: 'product' })
  | (Partial<CatalogData> & { kind: 'catalog' })
  | (Partial<PostData> & { kind: 'post' })
  | (Partial<NewsData> & { kind: 'news' })
  | null;
let embedded: Embedded | undefined;

/** The JSON a published page carries (<script type="application/json" id="page-data">), with its HTML blocks. */
export function readEmbedded(): Embedded {
  if (typeof document === 'undefined') return null;
  if (embedded === undefined) {
    embedded = null;
    const el = document.getElementById('page-data');
    if (el) {
      try {
        embedded = JSON.parse(el.textContent || 'null') as Embedded;
      } catch {
        embedded = null;
      }
    }
    if (embedded?.kind === 'product') {
      embedded.detailsHtml = document.querySelector('[data-details]')?.innerHTML ?? '';
    } else if (embedded?.kind === 'catalog') {
      embedded.html = document.querySelector('[data-catalog]')?.innerHTML ?? '';
    } else if (embedded?.kind === 'post') {
      // PHP leaves the four blocks out of #page-data: the page carries each once, in its HTML.
      const html = (sel: string) => document.querySelector(sel)?.innerHTML ?? '';
      embedded.noteHtml = html('[data-post-note]');
      embedded.coverHtml = html('[data-post-cover]');
      embedded.bodyHtml = html('[data-post-body]');
      embedded.filesHtml = html('[data-post-files]');
    } else if (embedded?.kind === 'news') {
      embedded.html = document.querySelector('[data-news]')?.innerHTML ?? '';
    }
  }
  return embedded;
}

/** Posts and the news list: the page-change sheet is down while these load, so never wait on them for ever. */
const API_TIMEOUT_MS = 10_000;

/** timeoutMs aborts the request, and the reading of its answer, after that long. Products pass none, as before. */
async function getJson(url: string, timeoutMs?: number): Promise<{ status: number; body: Record<string, unknown> }> {
  const signal = timeoutMs && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined;
  const r = await fetch(url, { headers: { accept: 'application/json' }, credentials: 'same-origin', signal });
  let body: Record<string, unknown> = {};
  try {
    body = (await r.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  return { status: r.status, body };
}

export async function loadProduct(slug: string, lang: Lang): Promise<ProductData> {
  const e = readEmbedded();
  if (e && e.kind === 'product' && e.slug === slug && e.lang === lang) return e as ProductData;
  const { status, body } = await getJson(`/api/product.php?slug=${encodeURIComponent(slug)}&lang=${lang}`);
  if (status === 404 || status === 400) throw new NotFoundError();
  if (status !== 200) throw new Error('product ' + status);
  if (typeof body.redirect === 'string') throw new RedirectError(localize(`/product/${body.redirect}/`, lang));
  return body.product as ProductData;
}

export async function loadCatalog(lang: Lang): Promise<CatalogData | null> {
  const e = readEmbedded();
  if (e && e.kind === 'catalog' && e.lang === lang) return e as CatalogData;
  try {
    const { status, body } = await getJson(`/api/catalog.php?lang=${lang}`);
    if (status !== 200) return null;
    return body as unknown as CatalogData;
  } catch {
    return null;
  }
}

/**
 * A post in a page language: from the published page itself (no request), else from /api/post.php. It throws
 * NotFoundError (404 or 400: the address goes to /<lang>/404/), RedirectError (an old slug: the post's address now)
 * or UnavailableError (anything else: the post can't be shown now, which is not a missing page). Nothing else.
 */
export async function loadPost(slug: string, lang: Lang): Promise<PostData> {
  const e = readEmbedded();
  if (e && e.kind === 'post' && e.slug === slug && e.lang === lang) return e as PostData;
  let res: { status: number; body: unknown };
  try {
    res = await getJson(`/api/post.php?slug=${encodeURIComponent(slug)}&lang=${lang}`, API_TIMEOUT_MS);
  } catch {
    throw new UnavailableError('network');
  }
  const { status } = res;
  if (status === 404 || status === 400) throw new NotFoundError();
  if (status !== 200) throw new UnavailableError(String(status));
  // JSON that isn't an object (null, a number) reads as an empty answer, so the checks below can't throw.
  const body = res.body && typeof res.body === 'object' ? (res.body as Record<string, unknown>) : {};
  if ('redirect' in body) {
    // A target that isn't a slug, or is this slug again, would loop or leave the site's addresses.
    const to = body.redirect;
    if (typeof to !== 'string' || !POST_SLUG_RE.test(to) || to === slug) throw new UnavailableError('redirect');
    throw new RedirectError(localize(`/${to}/`, lang));
  }
  const post = body.post as PostData | null | undefined;
  if (!post || post.kind !== 'post' || post.slug !== slug || post.lang !== lang || typeof post.bodyHtml !== 'string') {
    throw new UnavailableError('shape');
  }
  return post;
}

/** The news list in a language: from the published page itself, else from /api/news.php. null when it can't be had now. */
export async function loadNews(lang: Lang): Promise<NewsData | null> {
  const e = readEmbedded();
  if (e && e.kind === 'news' && e.lang === lang) return e as NewsData;
  try {
    const { status, body } = await getJson(`/api/news.php?lang=${lang}`, API_TIMEOUT_MS);
    if (status !== 200 || body.kind !== 'news' || body.lang !== lang || typeof body.html !== 'string') return null;
    return body as unknown as NewsData;
  } catch {
    return null;
  }
}
