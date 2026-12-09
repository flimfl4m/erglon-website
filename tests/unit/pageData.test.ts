import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NewsData, PostData } from '../../src/lib/types';

// How the app gets a post and the news list: from the published page itself, else
// from the PHP APIs, whose answers become the data, a redirect, a missing page or "unavailable". fetch and document are
// stand-ins, because the tests run in Node. The module keeps the page's own data once it has read it, so each test
// loads a fresh copy.

type PageDataModule = typeof import('../../src/lib/pageData');

/** A fresh copy of src/lib/pageData.ts, which has read no page yet. */
async function fresh(): Promise<PageDataModule> {
  vi.resetModules();
  return import('../../src/lib/pageData');
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const POST: PostData = {
  kind: 'post',
  slug: 'a',
  lang: 'de',
  textLang: 'de',
  sourceLang: 'bg',
  langs: ['en', 'de', 'bg'],
  translated: true,
  machine: false,
  official: true,
  title: 'Lieferung von Sensoren',
  description: 'Auswahl eines Lieferanten.',
  date: '2020-08-11',
  dateText: '11. August 2020',
  image: null,
  revision: 3,
  noteHtml: '<p class="post__note" role="note" lang="de">Inoffizielle Übersetzung.</p>',
  coverHtml: '<div class="date-plate grid-bg" aria-hidden="true"><span class="date-plate__day">11</span></div>',
  bodyHtml: '<p>x</p>',
  filesHtml: '<section class="post__files" aria-labelledby="post-files" lang="de"></section>',
};
/** The four blocks on the published page, by the selector they are read back from. */
const BLOCKS: Record<string, string> = {
  '[data-post-note]': POST.noteHtml,
  '[data-post-cover]': POST.coverHtml,
  '[data-post-body]': POST.bodyHtml,
  '[data-post-files]': POST.filesHtml,
};
/** #page-data on a published post: PHP leaves the four blocks out, because the page carries them in its HTML. */
const { noteHtml: _note, coverHtml: _cover, bodyHtml: _body, filesHtml: _files, ...POST_PAGE_DATA } = POST;

const NEWS: NewsData = { kind: 'news', lang: 'fr', revision: 3, count: 2, html: '<ul></ul>' };

/** An answer as the PHP APIs send it. */
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/** Stands in for fetch: every request gets respond(url, init). */
function stubFetch(respond: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const f = vi.fn(async (url: string, init: RequestInit = {}) => respond(url, init));
  vi.stubGlobal('fetch', f);
  return f;
}

/** A request that is never answered: it fails only when its signal aborts it, as the browser's fetch does. */
function hangingFetch() {
  return stubFetch(
    (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init.signal;
        if (signal?.aborted) reject(signal.reason);
        signal?.addEventListener('abort', () => reject(signal.reason));
      }),
  );
}

/** Stands in for a published page's document: the text of #page-data and the HTML inside the elements asked for. */
function stubPage(pageData: object | string, blocks: Record<string, string> = {}) {
  const text = typeof pageData === 'string' ? pageData : JSON.stringify(pageData);
  const doc = {
    getElementById: vi.fn((id: string) => (id === 'page-data' ? { textContent: text } : null)),
    querySelector: vi.fn((selector: string) => (Object.hasOwn(blocks, selector) ? { innerHTML: blocks[selector] } : null)),
  };
  vi.stubGlobal('document', doc);
  return doc;
}

/** What a promise rejected with, or undefined when it resolved. */
function failure(p: Promise<unknown>): Promise<unknown> {
  return p.then(
    () => undefined,
    (e: unknown) => e,
  );
}

/** fetch failing the way the browser's does when the network is down. */
const networkError = (): Response => {
  throw new TypeError('Failed to fetch');
};

describe('loadPost: /api/post.php', () => {
  it('asks for the slug and the language, with a time limit, and gives the post', async () => {
    const f = stubFetch(() => json(200, { ok: true, post: POST }));
    const m = await fresh();
    await expect(m.loadPost('a', 'de')).resolves.toEqual(POST);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('/api/post.php?slug=a&lang=de');
    expect(init).toMatchObject({ headers: { accept: 'application/json' }, credentials: 'same-origin' });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('encodes the slug', async () => {
    const f = stubFetch(() => json(400, { ok: false, error: 'invalid_slug' }));
    const m = await fresh();
    await expect(m.loadPost('a&lang=fr', 'de')).rejects.toBeInstanceOf(m.NotFoundError);
    expect(f.mock.calls[0][0]).toBe('/api/post.php?slug=a%26lang%3Dfr&lang=de');
  });

  for (const [status, error] of [[404, 'not_found'], [400, 'invalid_slug'], [400, 'invalid_lang']] as const) {
    it(`${status} ${error}: NotFoundError, so the address goes to the 404 page`, async () => {
      stubFetch(() => json(status, { ok: false, error }));
      const m = await fresh();
      await expect(m.loadPost('a', 'de')).rejects.toBeInstanceOf(m.NotFoundError);
    });
  }

  const unavailable: [string, () => Response][] = [
    ['503: the database or the news tables are down', () => json(503, { ok: false, error: 'unavailable' })],
    ['500', () => json(500, { ok: false, error: 'server_error' })],
    ['502 from a proxy, in HTML', () => new Response('<h1>Bad Gateway</h1>', { status: 502 })],
    ['a network error', networkError],
    ['a 200 that is not JSON', () => new Response('<!doctype html><title>x</title>', { status: 200 })],
    ['a 200 whose JSON is null', () => json(200, null)],
    ['a 200 without a post', () => json(200, { ok: true })],
    ['a 200 with another slug', () => json(200, { ok: true, post: { ...POST, slug: 'b' } })],
    ['a 200 in another language', () => json(200, { ok: true, post: { ...POST, lang: 'fr' } })],
    ['a 200 that is not a post', () => json(200, { ok: true, post: { ...POST, kind: 'product' } })],
    ['a 200 without the body', () => json(200, { ok: true, post: { ...POST, bodyHtml: null } })],
  ];
  for (const [name, respond] of unavailable) {
    it(`${name}: UnavailableError, not a missing page`, async () => {
      stubFetch(respond);
      const m = await fresh();
      await expect(m.loadPost('a', 'de')).rejects.toBeInstanceOf(m.UnavailableError);
    });
  }

  it('an old slug: RedirectError to the new slug in the same language', async () => {
    const cases = [
      [{ redirect: 'b' }, 'de', '/de/b/'],
      [{ redirect: 'b' }, 'en', '/b/'],
      // The key is followed whenever it is there.
      [{ ok: true, redirect: 'b' }, 'bg', '/bg/b/'],
    ] as const;
    for (const [body, lang, to] of cases) {
      stubFetch(() => json(200, body));
      const m = await fresh();
      const err = await failure(m.loadPost('a', lang));
      expect(err, lang).toBeInstanceOf(m.RedirectError);
      expect(err, lang).toMatchObject({ to });
    }
  });

  const badTargets: [string, unknown][] = [
    ['a name that is not a slug', 'Bad Slug'],
    ['the same slug, a loop', 'a'],
    ['a path instead of a slug', '/b/'],
    ['another site', 'https://example.com/'],
    ['an empty name', ''],
    ['a slug of 121 characters', 'b'.repeat(121)],
    ['null', null],
  ];
  for (const [name, to] of badTargets) {
    it(`a redirect to ${name}: UnavailableError, never a jump`, async () => {
      stubFetch(() => json(200, { redirect: to }));
      const m = await fresh();
      await expect(m.loadPost('a', 'de')).rejects.toBeInstanceOf(m.UnavailableError);
    });
  }

  it('gives up after 10 s: the request is aborted and the post is unavailable', async () => {
    // Fake timers don't reach AbortSignal.timeout, so the test hands out the signal and aborts it itself.
    const timer = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timer.signal);
    const f = hangingFetch();
    const m = await fresh();
    const result = failure(m.loadPost('a', 'de'));
    await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(1));
    expect(timeout).toHaveBeenCalledWith(10_000);
    expect(f.mock.calls[0][1]?.signal).toBe(timer.signal);
    timer.abort(new DOMException('signal timed out', 'TimeoutError'));
    expect(await result).toBeInstanceOf(m.UnavailableError);
  });

  it('asks without a time limit where the browser has no AbortSignal.timeout', async () => {
    vi.stubGlobal('AbortSignal', {});
    const f = stubFetch(() => json(200, { ok: true, post: POST }));
    const m = await fresh();
    await expect(m.loadPost('a', 'de')).resolves.toEqual(POST);
    expect(f.mock.calls[0][1]?.signal).toBeUndefined();
  });
});

describe('loadNews: /api/news.php', () => {
  it('asks for the language, with a time limit, and gives the list', async () => {
    const f = stubFetch(() => json(200, NEWS));
    const m = await fresh();
    await expect(m.loadNews('fr')).resolves.toEqual(NEWS);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('/api/news.php?lang=fr');
    expect(init).toMatchObject({ headers: { accept: 'application/json' }, credentials: 'same-origin' });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  const down: [string, () => Response][] = [
    ['503', () => json(503, { ok: false, error: 'unavailable' })],
    ['400', () => json(400, { ok: false, error: 'invalid_lang' })],
    ['a network error', networkError],
    ['a 200 of another kind', () => json(200, { ...NEWS, kind: 'catalog' })],
    ['a 200 in another language', () => json(200, { ...NEWS, lang: 'de' })],
    ['a 200 without the list', () => json(200, { ...NEWS, html: null })],
    ['a 200 that is not JSON', () => new Response('<!doctype html><title>x</title>', { status: 200 })],
    ['a 200 whose JSON is null', () => json(200, null)],
  ];
  for (const [name, respond] of down) {
    it(`${name}: null, so the page shows the list as down`, async () => {
      stubFetch(respond);
      const m = await fresh();
      await expect(m.loadNews('fr')).resolves.toBeNull();
    });
  }

  it('gives up after 10 s with null', async () => {
    const timer = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timer.signal);
    const f = hangingFetch();
    const m = await fresh();
    const result = m.loadNews('fr');
    await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(1));
    expect(timeout).toHaveBeenCalledWith(10_000);
    timer.abort(new DOMException('signal timed out', 'TimeoutError'));
    expect(await result).toBeNull();
  });
});

describe('the published page\'s own data', () => {
  it('a post: #page-data plus the four blocks from the DOM, with no request', async () => {
    const doc = stubPage(POST_PAGE_DATA, BLOCKS);
    const f = stubFetch(() => json(500, {}));
    const m = await fresh();
    await expect(m.loadPost('a', 'de')).resolves.toEqual(POST);
    expect(f).not.toHaveBeenCalled();
    expect(doc.getElementById).toHaveBeenCalledWith('page-data');
  });

  it('a block the page lacks reads as empty', async () => {
    stubPage(POST_PAGE_DATA, { '[data-post-body]': POST.bodyHtml });
    const m = await fresh();
    await expect(m.loadPost('a', 'de')).resolves.toMatchObject({ noteHtml: '', coverHtml: '', bodyHtml: POST.bodyHtml, filesHtml: '' });
  });

  it('another slug or another language still asks the API', async () => {
    stubPage(POST_PAGE_DATA, BLOCKS);
    const f = stubFetch((url) => {
      const asked = new URL(url, 'https://erglon.com').searchParams;
      return json(200, { ok: true, post: { ...POST, slug: asked.get('slug'), lang: asked.get('lang') } });
    });
    const m = await fresh();
    await expect(m.loadPost('b', 'de')).resolves.toMatchObject({ slug: 'b', lang: 'de' });
    await expect(m.loadPost('a', 'fr')).resolves.toMatchObject({ slug: 'a', lang: 'fr' });
    expect(f.mock.calls.map((c) => c[0])).toEqual(['/api/post.php?slug=b&lang=de', '/api/post.php?slug=a&lang=fr']);
  });

  it('reads the page once: going back to it later uses what was read, though React has changed the DOM since', async () => {
    const blocks = { ...BLOCKS };
    const doc = stubPage(POST_PAGE_DATA, blocks);
    const f = stubFetch(() => json(200, { ok: true, post: { ...POST, slug: 'b', bodyHtml: '<p>b</p>' } }));
    const m = await fresh();
    await expect(m.loadPost('a', 'de')).resolves.toEqual(POST);
    blocks['[data-post-body]'] = '<p>b</p>';
    await expect(m.loadPost('b', 'de')).resolves.toMatchObject({ slug: 'b' });
    await expect(m.loadPost('a', 'de')).resolves.toEqual(POST);
    expect(f).toHaveBeenCalledTimes(1);
    expect(doc.getElementById).toHaveBeenCalledTimes(1);
  });

  it('a page of another kind is not a post, even with the same slug', async () => {
    stubPage({ kind: 'product', slug: 'a', lang: 'de' }, { '[data-details]': '<dl></dl>' });
    const f = stubFetch(() => json(200, { ok: true, post: POST }));
    const m = await fresh();
    await expect(m.loadPost('a', 'de')).resolves.toEqual(POST);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('a #page-data that is not JSON is passed over', async () => {
    stubPage('{"kind":"post",', BLOCKS);
    const f = stubFetch(() => json(200, { ok: true, post: POST }));
    const m = await fresh();
    await expect(m.loadPost('a', 'de')).resolves.toEqual(POST);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('the news list: #page-data plus [data-news], with no request; another language asks the API', async () => {
    const { html: _html, ...newsPageData } = NEWS;
    stubPage(newsPageData, { '[data-news]': NEWS.html });
    const f = stubFetch(() => json(200, { ...NEWS, lang: 'de' }));
    const m = await fresh();
    await expect(m.loadNews('fr')).resolves.toEqual(NEWS);
    expect(f).not.toHaveBeenCalled();
    await expect(m.loadNews('de')).resolves.toEqual({ ...NEWS, lang: 'de' });
    expect(f.mock.calls.map((c) => c[0])).toEqual(['/api/news.php?lang=de']);
  });
});

// Products must not change. entry-client turns an UnavailableError into null data, which only the post
// page handles, so loadProduct must never throw one; nor does it get the posts' time limit.
describe('products and the catalogue are unchanged', () => {
  const PRODUCT = { kind: 'product', slug: 'truvision-640', lang: 'de', name: 'TruVision 640', detailsHtml: '<dl></dl>' };
  const CATALOG = { kind: 'catalog', lang: 'fr', revision: 4, html: '<section></section>', categories: [] };

  it('loadProduct asks without a time limit and gives the product', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const f = stubFetch(() => json(200, { ok: true, product: PRODUCT }));
    const m = await fresh();
    await expect(m.loadProduct('truvision-640', 'de')).resolves.toEqual(PRODUCT);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('/api/product.php?slug=truvision-640&lang=de');
    expect(init?.signal).toBeUndefined();
    expect(timeout).not.toHaveBeenCalled();
  });

  it('loadProduct: 404 is NotFoundError, a retired slug a RedirectError, a server error a plain Error', async () => {
    const m = await fresh();
    stubFetch(() => json(404, { ok: false, error: 'not_found' }));
    await expect(m.loadProduct('truvision-640', 'de')).rejects.toBeInstanceOf(m.NotFoundError);
    stubFetch(() => json(200, { redirect: 'truvision-640-pro' }));
    const moved = await failure(m.loadProduct('truvision-640', 'de'));
    expect(moved).toBeInstanceOf(m.RedirectError);
    expect(moved).toMatchObject({ to: '/de/product/truvision-640-pro/' });
    for (const respond of [() => json(503, { ok: false, error: 'unavailable' }), networkError]) {
      stubFetch(respond);
      const err = await failure(m.loadProduct('truvision-640', 'de'));
      expect(err).toBeInstanceOf(Error);
      expect(err).not.toBeInstanceOf(m.UnavailableError);
    }
  });

  it('loadCatalog asks without a time limit; null when the API fails', async () => {
    const f = stubFetch(() => json(200, CATALOG));
    const m = await fresh();
    await expect(m.loadCatalog('fr')).resolves.toEqual(CATALOG);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('/api/catalog.php?lang=fr');
    expect(init?.signal).toBeUndefined();
    stubFetch(() => json(503, { ok: false, error: 'unavailable' }));
    await expect(m.loadCatalog('fr')).resolves.toBeNull();
  });

  it('a product page and the catalogue page still read their HTML from the DOM', async () => {
    const f = stubFetch(() => json(500, {}));
    const { detailsHtml, ...productPageData } = PRODUCT;
    stubPage(productPageData, { '[data-details]': detailsHtml });
    let m = await fresh();
    await expect(m.loadProduct('truvision-640', 'de')).resolves.toEqual(PRODUCT);
    const { html, ...catalogPageData } = CATALOG;
    stubPage(catalogPageData, { '[data-catalog]': html });
    m = await fresh();
    await expect(m.loadCatalog('fr')).resolves.toEqual(CATALOG);
    expect(f).not.toHaveBeenCalled();
  });
});
