import { LANGS, type Lang } from './lib/langs';
import { normalizePath, splitLang, localize } from './lib/paths';
import type { PageModule, Params } from './lib/types';
import type { Namespace } from './i18n';
import { loadProduct, loadCatalog, loadNews, loadPost } from './lib/pageData';
import { isPostSlug, POST_TEMPLATE_SLUG } from './lib/postSlug';

export type RouteId =
  | 'home' | 'about' | 'products' | 'product' | 'oled' | 'processors' | 'news' | 'post'
  | 'contact' | 'ceo' | 'terms' | 'privacy' | 'notfound' | 'styleguide' | 'corerender';

export interface RouteDef {
  id: RouteId;
  /** Path without the language prefix; ':name' segments are parameters. */
  pattern: string;
  langs: readonly Lang[];
  /** 'published': PHP writes the HTML; the build writes a template, and for routes without parameters a replace-mode default page. */
  render: 'static' | 'published';
  sitemap: boolean;
  dev?: boolean;
  load: () => Promise<PageModule<any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
  data?: (m: Match) => Promise<unknown>;
  /** The string namespaces the page needs beyond the shell's (i18n/index.ts); all of them when omitted. */
  strings?: readonly Namespace[];
}

export interface Match {
  route: RouteDef;
  lang: Lang;
  params: Params;
  /** Full path with the language prefix. */
  path: string;
  /** Path without the language prefix. */
  rest: string;
}

const EN: readonly Lang[] = ['en'];

export const ROUTES: RouteDef[] = [
  { id: 'home', pattern: '/', langs: LANGS, render: 'static', sitemap: true, strings: ['home', 'core'], load: () => import('./pages/Home') },
  { id: 'about', pattern: '/about-us/', langs: LANGS, render: 'static', sitemap: true, strings: ['about'], load: () => import('./pages/About') },
  { id: 'products', pattern: '/products/', langs: LANGS, render: 'published', sitemap: true, strings: ['products'], load: () => import('./pages/Products'), data: (m) => loadCatalog(m.lang) },
  { id: 'product', pattern: '/product/:slug/', langs: LANGS, render: 'published', sitemap: false, strings: ['product'], load: () => import('./pages/Product'), data: (m) => loadProduct(m.params.slug, m.lang) },
  { id: 'oled', pattern: '/oled-displays/', langs: LANGS, render: 'static', sitemap: true, strings: ['products', 'notes'], load: () => import('./pages/Note') },
  { id: 'processors', pattern: '/next-level-media-processors/', langs: LANGS, render: 'static', sitemap: true, strings: ['products', 'notes'], load: () => import('./pages/Note') },
  { id: 'news', pattern: '/news/', langs: LANGS, render: 'published', sitemap: true, strings: ['news'], load: () => import('./pages/News'), data: (m) => loadNews(m.lang) },
  { id: 'contact', pattern: '/contact-us/', langs: LANGS, render: 'static', sitemap: true, strings: [], load: () => import('./pages/Contact') },
  { id: 'ceo', pattern: '/george-stantchev/', langs: EN, render: 'static', sitemap: true, strings: [], load: () => import('./pages/Ceo') },
  { id: 'terms', pattern: '/terms-and-conditions/', langs: LANGS, render: 'static', sitemap: true, strings: ['legal'], load: () => import('./pages/Legal') },
  { id: 'privacy', pattern: '/privacy-policy/', langs: LANGS, render: 'static', sitemap: true, strings: ['legal'], load: () => import('./pages/Legal') },
  { id: 'notfound', pattern: '/404/', langs: LANGS, render: 'static', sitemap: false, strings: [], load: () => import('./pages/NotFound') },
  { id: 'styleguide', pattern: '/styleguide/', langs: EN, render: 'static', sitemap: false, dev: true, load: () => import('./pages/Styleguide') },
  { id: 'corerender', pattern: '/dev/core-render/', langs: EN, render: 'static', sitemap: false, dev: true, load: () => import('./pages/CoreRender') },
  // Last: news posts. One slug at the top level, in every language: any slug-shaped name the site doesn't use itself.
  { id: 'post', pattern: '/:post/', langs: LANGS, render: 'published', sitemap: false, strings: ['news'], load: () => import('./pages/Post'), data: (m) => loadPost(m.params.post, m.lang) },
];

function matchPattern(pattern: string, rest: string): Params | null {
  const a = pattern.split('/').filter(Boolean);
  const b = rest.split('/').filter(Boolean);
  if (a.length !== b.length) return null;
  const params: Params = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) params[a[i].slice(1)] = b[i];
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

export const SHOW_DEV_ROUTES = import.meta.env.DEV || import.meta.env.VITE_DEV_ROUTES === '1';

/**
 * The route of an address, or null. `template` is for the build's post template alone: the post route then takes
 * 'x-template' (reserved, so never a post) and nothing else.
 */
export function matchPath(pathname: string, opts: { dev?: boolean; template?: boolean } = {}): Match | null {
  const path = normalizePath(pathname);
  const { lang, rest } = splitLang(path);
  for (const route of ROUTES) {
    if (route.dev && !(opts.dev ?? SHOW_DEV_ROUTES)) continue;
    if (!route.langs.includes(lang)) continue;
    const params = matchPattern(route.pattern, rest);
    if (!params) continue;
    if (route.id === 'post' && !(opts.template ? params.post === POST_TEMPLATE_SLUG : isPostSlug(params.post))) continue;
    if (route.id === 'product' && !/^[a-z0-9][a-z0-9-]{0,80}$/.test(params.slug)) continue;
    return { route, lang, params, path: localize(rest, lang), rest };
  }
  return null;
}

export function routeById(id: RouteId): RouteDef {
  const r = ROUTES.find((x) => x.id === id);
  if (!r) throw new Error('route ' + id);
  return r;
}

/** Path of a route in a language (static patterns only). */
export function pathOf(id: RouteId, lang: Lang, params: Params = {}): string {
  const r = routeById(id);
  const rest = r.pattern.replace(/:([a-z]+)/g, (_, k: string) => params[k] ?? '');
  return localize(rest, r.langs.includes(lang) ? lang : 'en');
}
