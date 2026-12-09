import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { matchPath, routeById, ROUTES } from '../../src/routes';
import { UnavailableError } from '../../src/lib/pageData';
import { isPostSlug, POST_SLUG_RE, POST_TEMPLATE_SLUG, RESERVED_TOP } from '../../src/lib/postSlug';
import { POST_SLUG_RE as SLUG_TS_RE } from '../../src/lib/slug';
import { LANGS } from '../../src/lib/langs';
import { localize } from '../../src/lib/paths';
import reserved from '../../src/content/reserved.json';
import redirects from '../../src/content/redirects.json';

// News posts live at /<slug>/ and /<lang>/<slug>/. The router takes any slug-shaped name the site
// doesn't use itself (src/content/reserved.json), after every other route. The inline guard, the publisher and the
// admin apply the same rule; tests/php/news_test.php checks that PHP's copy of the names is complete.

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/** The longest seed slug: 99 characters. */
const ARTICLE = 'the-evolution-of-compact-thermal-cores-and-ai-enhanced-multi-spectrum-vision-for-tactical-dominance';
/** The seed posts: content/news/<slug>.json. Their translations are <slug>.<lang>.json. */
const SEED_SLUGS = readdirSync(join(ROOT, 'content/news'))
  .filter((f) => /^[a-z0-9-]+\.json$/.test(f))
  .map((f) => f.slice(0, -'.json'.length));
/** The old addresses of redirects.json: the stubs and the inline guard's map. */
const OLD_ADDRESSES = [...Object.keys(redirects.stubs), ...Object.keys(redirects.guard)];
const NOT_EN = LANGS.filter((l) => l !== 'en');

const first = (path: string) => path.split('/').filter(Boolean)[0] ?? '';
const ascii = (s: string) => /^[\x20-\x7e]*$/.test(s);
/** The route id of an address, or null. Without the dev routes unless asked, as in production. */
function routeOf(path: string, opts: { dev?: boolean; template?: boolean } = {}): string | null {
  return matchPath(path, { dev: false, ...opts })?.route.id ?? null;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the post route', () => {
  it('takes a slug at the top level, in English', () => {
    const m = matchPath('/covid-19/', { dev: false });
    expect(m?.route.id).toBe('post');
    expect(m).toMatchObject({ lang: 'en', params: { post: 'covid-19' }, path: '/covid-19/', rest: '/covid-19/' });
  });

  it('takes the same slug after every other language prefix', () => {
    for (const l of NOT_EN) {
      const m = matchPath(`/${l}/covid-19/`, { dev: false });
      expect(m?.route.id, l).toBe('post');
      expect(m, l).toMatchObject({ lang: l, params: { post: 'covid-19' }, path: `/${l}/covid-19/`, rest: '/covid-19/' });
    }
  });

  it('takes slugs of 1 to 120 characters', () => {
    expect(ARTICLE).toHaveLength(99);
    for (const s of ['a', '2020', ARTICLE, 'a'.repeat(120)]) expect(routeOf(`/${s}/`), s).toBe('post');
    expect(routeOf(`/${'a'.repeat(121)}/`)).toBeNull();
    expect(routeOf(`/de/${'a'.repeat(121)}/`)).toBeNull();
  });

  it('allows double and trailing hyphens, as the slug rule does', () => {
    for (const s of ['covid--19', 'covid-']) expect(routeOf(`/${s}/`), s).toBe('post');
  });

  it('refuses names that are not slug-shaped, in every language', () => {
    for (const s of ['Covid-19', 'COVID-19', 'covid_19', '-covid', 'covid.19', 'covid 19', 'ковид-19']) {
      for (const l of LANGS) expect(routeOf(localize(`/${s}/`, l)), `${l}: ${s}`).toBeNull();
    }
  });

  it('takes one segment only', () => {
    expect(routeOf('/covid-19/more/')).toBeNull();
    expect(routeOf('/fr/covid-19/more/')).toBeNull();
  });

  it('does not read /en/ as a language prefix', () => {
    expect(routeOf('/en/covid-19/')).toBeNull();
    expect(routeOf('/en/')).toBeNull();
  });
});

describe('reserved names', () => {
  it('are never a post, in any language, with or without the dev routes', () => {
    for (const n of reserved.top) {
      expect(isPostSlug(n), n).toBe(false);
      for (const l of LANGS) {
        const path = localize(`/${n}/`, l);
        for (const dev of [false, true]) expect(routeOf(path, { dev }), `${path} (dev ${dev})`).not.toBe('post');
      }
    }
  });

  it('keep the routes they belong to', () => {
    expect(routeOf('/news/')).toBe('news');
    expect(routeOf('/de/news/')).toBe('news');
    expect(routeOf('/bg/news/')).toBe('news');
    expect(routeOf('/about-us/')).toBe('about');
    expect(routeOf('/404/')).toBe('notfound');
    expect(routeOf('/george-stantchev/')).toBe('ceo');
    const product = matchPath('/product/truvision-640-pro/', { dev: false });
    expect(product?.route.id).toBe('product');
    expect(product?.params).toEqual({ slug: 'truvision-640-pro' });
  });

  it('lead nowhere when no other route takes them', () => {
    const paths = ['/x-template/', '/fr/x-template/', '/shop/', '/wp-admin/', '/feed/', '/product/', '/de/de/', '/fr/george-stantchev/', '/styleguide/'];
    for (const p of paths) expect(routeOf(p), p).toBeNull();
    // The styleguide is a dev route: it exists only when the dev routes are on.
    expect(routeOf('/styleguide/', { dev: true })).toBe('styleguide');
  });

  it('cover the old addresses, so none of them is a post', () => {
    for (const p of OLD_ADDRESSES) expect(routeOf(p), p).not.toBe('post');
  });

  it('isPostSlug is the slug rule without the reserved names', () => {
    expect(isPostSlug('covid-19')).toBe(true);
    expect(isPostSlug('a'.repeat(120))).toBe(true);
    expect(isPostSlug('shop')).toBe(false);
    for (const s of ['x-template', 'en', 'news', '', 'Covid-19', 'covid_19', 'a'.repeat(121)]) expect(isPostSlug(s), s).toBe(false);
  });
});

describe('template mode (the build renders the post template at /x-template/)', () => {
  it('takes x-template as a post, in every language', () => {
    for (const l of LANGS) {
      const m = matchPath(localize('/x-template/', l), { template: true });
      expect(m?.route.id, l).toBe('post');
      // The language links are made from rest: PHP replaces the literal '/x-template/' with the post's slug.
      expect(m, l).toMatchObject({ lang: l, params: { post: POST_TEMPLATE_SLUG }, rest: '/x-template/' });
    }
  });

  it('takes no other slug', () => {
    expect(routeOf('/covid-19/', { template: true })).toBeNull();
    expect(routeOf('/fr/covid-19/', { template: true })).toBeNull();
    for (const n of reserved.top.filter((x) => x !== POST_TEMPLATE_SLUG)) {
      expect(routeOf(`/${n}/`, { template: true }), n).not.toBe('post');
    }
  });

  it('leaves the other routes as they are', () => {
    expect(routeOf('/news/', { template: true })).toBe('news');
    expect(routeOf('/product/x-template/', { template: true })).toBe('product');
    expect(routeOf('/fr/product/truvision-640-pro/', { template: true })).toBe('product');
  });
});

describe('the post and news routes', () => {
  it('posts: one slug in every language, published by PHP, not in the build\'s sitemap', () => {
    const post = routeById('post');
    expect(post.pattern).toBe('/:post/');
    expect([...post.langs]).toEqual([...LANGS]);
    expect(post.render).toBe('published');
    expect(post.sitemap).toBe(false);
    expect(post.data).toBeTypeOf('function');
  });

  it('the news list: published by PHP in every language, and in the sitemap', () => {
    const news = routeById('news');
    expect([...news.langs]).toEqual([...LANGS]);
    expect(news.render).toBe('published');
    expect(news.sitemap).toBe(true);
    expect(news.data).toBeTypeOf('function');
  });

  it('posts come last, so every other route is tried first', () => {
    expect(ROUTES[ROUTES.length - 1].id).toBe('post');
  });

  it('load from /api/post.php and /api/news.php with the address\'s slug and language', async () => {
    const api = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{"ok":false,"error":"unavailable"}', { status: 503 }));
    vi.stubGlobal('fetch', api);
    const post = matchPath('/de/covid-19/', { dev: false });
    const news = matchPath('/bg/news/', { dev: false });
    if (!post || !news) throw new Error('no route');
    await expect(post.route.data?.(post)).rejects.toBeInstanceOf(UnavailableError);
    await expect(news.route.data?.(news)).resolves.toBeNull();
    expect(api.mock.calls.map((c) => c[0])).toEqual(['/api/post.php?slug=covid-19&lang=de', '/api/news.php?lang=bg']);
  });
});

describe('src/content/reserved.json', () => {
  const top = reserved.top;

  it('is sorted and unique', () => {
    expect(top).toEqual([...top].sort());
    expect(new Set(top).size).toBe(top.length);
  });

  it('is what postSlug.ts reserves, with slug.ts\'s rule and the template slug', () => {
    expect([...RESERVED_TOP]).toEqual(top);
    // slug.ts holds the only definition of the rule; postSlug.ts passes it on.
    expect(POST_SLUG_RE).toBe(SLUG_TS_RE);
    expect(POST_TEMPLATE_SLUG).toBe('x-template');
    expect(POST_TEMPLATE_SLUG).toMatch(POST_SLUG_RE);
    expect(top).toContain(POST_TEMPLATE_SLUG);
  });

  it('holds the language codes and every route\'s first segment, dev routes too', () => {
    const segments = ROUTES.map((r) => first(r.pattern)).filter((s) => s !== '' && !s.startsWith(':'));
    expect(segments).toEqual(expect.arrayContaining(['news', 'george-stantchev', 'styleguide', 'dev']));
    for (const s of [...LANGS, ...segments]) expect(top, s).toContain(s);
  });

  it('holds the first segment of every old address written in ASCII', () => {
    for (const p of OLD_ADDRESSES) {
      // The two Cyrillic WordPress addresses can never equal a slug.
      if (ascii(first(p))) expect(top, p).toContain(first(p));
    }
  });

  it('holds the server folders, the old WordPress folders and everything public/ puts at the top of the site', () => {
    const server = ['admin', 'api', 'assets', 'files', 'icons', 'og', 'private', 'uploads'];
    const wordpress = ['feed', 'wp-admin', 'wp-content', 'wp-includes', 'wp-json'];
    // Dot files (.htaccess) can never be a slug.
    const pub = readdirSync(join(ROOT, 'public')).filter((n) => !n.startsWith('.'));
    expect(pub).toEqual(expect.arrayContaining(['api', 'assets', 'files']));
    for (const n of [...server, ...wordpress, ...pub]) expect(top, n).toContain(n);
  });
});

describe('the seed posts', () => {
  it('each has a post address in every language', () => {
    expect(SEED_SLUGS).toContain(ARTICLE);
    for (const slug of SEED_SLUGS) {
      expect(isPostSlug(slug), slug).toBe(true);
      for (const l of LANGS) {
        const m = matchPath(localize(`/${slug}/`, l), { dev: false });
        expect(m?.route.id, `${l}: ${slug}`).toBe('post');
        expect(m?.params.post, `${l}: ${slug}`).toBe(slug);
      }
    }
  });

  it('the two Cyrillic WordPress addresses lead to the Bulgarian pages of their posts', () => {
    const cyrillic = Object.entries(redirects.guard).filter(([from]) => !ascii(first(from)));
    expect(cyrillic).toHaveLength(2);
    for (const [from, to] of cyrillic) {
      expect(routeOf(from), from).toBeNull();
      const m = matchPath(to, { dev: false });
      expect(m?.route.id, to).toBe('post');
      expect(m?.lang, to).toBe('bg');
      expect(SEED_SLUGS, to).toContain(m?.params.post);
    }
  });
});
