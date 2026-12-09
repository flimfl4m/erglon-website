import { renderToString } from 'react-dom/server';
import { App, type PageState } from './app/App';
import { matchPath, ROUTES } from './routes';
import { loadStrings } from './i18n';
import { completeHead, renderHead } from './app/head';
import { LANGS, LANG_META, type Lang } from './lib/langs';
import { POST_SLUG_RE, POST_TEMPLATE_SLUG } from './lib/postSlug';
import type { CatalogData, NewsData, PostData, ProductData } from './lib/types';

// Read by scripts/prerender.mjs: the routes, the languages, and the post slug rule (the inline guard is built from it).
export { ROUTES, LANGS, LANG_META, POST_SLUG_RE };

const phpStrings = import.meta.glob<{ default: Record<string, unknown> }>('./i18n/*/php.json', { eager: true });

/** A language's strings plus its 'php' namespace (not in the client bundle; the build writes it for PHP). */
export async function stringsFor(lang: string) {
  const s = await loadStrings(lang as (typeof LANGS)[number]);
  const php = phpStrings[`./i18n/${lang}/php.json`]?.default;
  if (!php) throw new Error('php strings missing for ' + lang);
  return { ...s, php };
}

export interface RenderResult {
  html: string;
  head: string;
  lang: string;
  path: string;
  render: 'hydrate' | 'replace';
  routeId: string;
}

/**
 * Server-renders one address: its #root HTML, its head and its render mode. Published routes never load their data
 * here: prerender passes it (a template's token data, or null for a list's default page). `template` is for the post
 * template alone: its address, /x-template/, is reserved, so it matches the post route only in that mode.
 */
export async function render(url: string, opts: { data?: unknown; dev?: boolean; template?: boolean } = {}): Promise<RenderResult> {
  const match = matchPath(url, { dev: opts.dev ?? false, template: opts.template ?? false });
  if (!match) throw new Error('No route for ' + url);
  const [mod, strings] = await Promise.all([match.route.load(), loadStrings(match.lang)]);
  let data = opts.data;
  if (data === undefined && match.route.render === 'static' && match.route.data) data = await match.route.data(match);
  if (data === undefined) data = null;
  const state: PageState = { match, mod, data, strings, key: 0 };
  const html = renderToString(<App initial={state} />);
  const head = completeHead(mod.head({ lang: match.lang, path: match.path, rest: match.rest, params: match.params, data, s: strings }), match);
  return {
    html,
    head: renderHead(head, match.lang),
    lang: match.lang,
    path: match.path,
    render: match.route.render === 'published' ? 'replace' : 'hydrate',
    routeId: match.route.id,
  };
}

export type TemplateKind = 'product' | 'catalog' | 'post' | 'news';

/** Token data for the publisher's templates (PHP replaces %%TOKENS%% and fills the slots). */
export function templateData(kind: TemplateKind, lang: string): ProductData | CatalogData | PostData | NewsData {
  const l = lang as Lang;
  if (kind === 'news') return { kind: 'news', lang: l, revision: 0, count: 0, html: '<!--slot:news-->', template: true };
  if (kind === 'post') {
    // PHP fills the tokens with the values it also writes into #page-data, so the page hydrates. The slug is never
    // printed: the language links hold it as '/x-template/', which PHP turns into '/<slug>/'. No picture either: the
    // cover is a slot, and PHP puts its preload in the head slot.
    return {
      kind: 'post',
      slug: POST_TEMPLATE_SLUG,
      lang: l,
      // A token: React prints it as <article lang>, and PHP writes the language of the text shown.
      textLang: '%%TEXT_LANG%%' as unknown as Lang,
      sourceLang: l,
      langs: [...LANGS],
      translated: false,
      machine: false,
      official: false,
      title: '%%TITLE%%',
      description: '',
      date: '%%DATE_ISO%%',
      dateText: '%%DATE%%',
      image: null,
      revision: 0,
      noteHtml: '<!--slot:note-->',
      coverHtml: '<!--slot:cover-->',
      bodyHtml: '<!--slot:body-->',
      filesHtml: '<!--slot:files-->',
      template: true,
    };
  }
  if (kind === 'catalog') {
    return { kind: 'catalog', lang: l, html: '<!--slot:catalog-->', categories: [], template: true };
  }
  return {
    kind: 'product',
    template: true,
    slug: '%%SLUG%%',
    lang: l,
    name: '%%NAME%%',
    summary: '%%SUMMARY%%',
    sku: '%%SKU%%',
    category: { slug: '%%CATEGORY_SLUG%%', name: '%%CATEGORY%%' },
    highlights: ['%%HL1%%', '%%HL2%%', '%%HL3%%', '%%HL4%%', '%%HL5%%', '%%HL6%%'],
    // Width and height are tokens too (React prints them as attributes); the casts only satisfy the type.
    image: { src: '%%IMG_SRC%%', srcset: '%%IMG_SRCSET%%', alt: '%%IMG_ALT%%', w: '%%IMG_W%%' as unknown as number, h: '%%IMG_H%%' as unknown as number },
    detailsHtml: '<!--slot:details-->',
  };
}
