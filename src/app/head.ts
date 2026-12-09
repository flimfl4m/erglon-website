import { LANG_META, LANGS, type Lang } from '../lib/langs';
import { absolute, localize } from '../lib/paths';
import type { HeadData, HeadLink } from '../lib/types';
import type { Match } from '../routes';

const ORG = {
  '@type': 'Organization',
  '@id': 'https://erglon.com/#organization',
  name: 'Erglon Group LTD',
  alternateName: 'ERGLON',
  url: 'https://erglon.com/',
  logo: 'https://erglon.com/icons/erglon-logo-512.png',
  email: 'info@erglon.com',
  telephone: '+359898612354',
  address: {
    '@type': 'PostalAddress',
    streetAddress: '7 Rozova Dolina Blvd',
    addressLocality: 'Kazanlak',
    postalCode: '6100',
    addressCountry: 'BG',
  },
  sameAs: [
    'https://www.facebook.com/ErglonGroupLTD',
    'https://www.linkedin.com/company/erglon-ltd/',
    'https://www.instagram.com/erglon_group/',
    'https://x.com/Erglon_LTD',
  ],
};

/** hreflang links for a route that exists in these languages. */
export function alternatesFor(rest: string, langs: readonly Lang[]): HeadLink[] {
  const links: HeadLink[] = langs.map((l) => ({ hreflang: l, href: localize(rest, l) }));
  if (langs.includes('en')) links.push({ hreflang: 'x-default', href: localize(rest, 'en') });
  return links;
}

export function breadcrumbLd(items: { name: string; path: string }[]): object {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: absolute(it.path) })),
  };
}

export function orgLd(): object {
  return { '@context': 'https://schema.org', ...ORG };
}

/** Fill the defaults every page shares. */
export function completeHead(head: HeadData, m: Match): HeadData {
  const langs = m.route.langs;
  return {
    canonical: m.path,
    alternates: langs.length > 1 ? alternatesFor(m.rest, langs) : undefined,
    ogType: 'website',
    ...head,
    // A page without a picture of its own (a post with no image) keeps the language's default card.
    ogImage: head.ogImage ?? `/og/default-${m.lang}.jpg`,
    jsonLd: [orgLd(), ...(head.jsonLd ?? [])],
  };
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function ldJson(o: object): string {
  return JSON.stringify(o).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

export function renderHead(head: HeadData, lang: Lang): string {
  if (head.slot) return '<!--slot:head-->';
  const out: string[] = [];
  out.push(`<title>${esc(head.title)}</title>`);
  if (head.description) out.push(`<meta name="description" content="${esc(head.description)}">`);
  if (head.noindex) out.push('<meta name="robots" content="noindex">');
  if (head.canonical) out.push(`<link rel="canonical" href="${esc(absolute(head.canonical))}">`);
  for (const a of head.alternates ?? []) out.push(`<link rel="alternate" hreflang="${a.hreflang}" href="${esc(absolute(a.href))}">`);
  out.push(`<meta property="og:site_name" content="ERGLON">`);
  out.push(`<meta property="og:type" content="${head.ogType ?? 'website'}">`);
  out.push(`<meta property="og:title" content="${esc(head.title)}">`);
  if (head.description) out.push(`<meta property="og:description" content="${esc(head.description)}">`);
  if (head.canonical) out.push(`<meta property="og:url" content="${esc(absolute(head.canonical))}">`);
  if (head.ogImage) {
    const img = head.ogImage.startsWith('http') ? head.ogImage : absolute(head.ogImage);
    out.push(`<meta property="og:image" content="${esc(img)}">`);
    if (head.ogImage.startsWith('/og/')) out.push('<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">');
  }
  out.push(`<meta property="og:locale" content="${LANG_META[lang].ogLocale}">`);
  out.push('<meta name="twitter:card" content="summary_large_image">');
  for (const ld of head.jsonLd ?? []) out.push(`<script type="application/ld+json">${ldJson(ld)}</script>`);
  return out.join('\n');
}

/** Client side: update the tags that change between pages. */
export function applyHead(head: HeadData, lang: Lang, path: string): void {
  document.title = head.title;
  const html = document.documentElement;
  html.lang = lang;
  html.dataset.path = path;
  const setMeta = (sel: string, attr: string, key: string, value: string | undefined) => {
    let el = document.head.querySelector<HTMLMetaElement>(sel);
    if (!value) {
      el?.remove();
      return;
    }
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute(attr, key);
      document.head.appendChild(el);
    }
    el.content = value;
  };
  setMeta('meta[name="description"]', 'name', 'description', head.description);
  setMeta('meta[name="robots"]', 'name', 'robots', head.noindex ? 'noindex' : undefined);
  setMeta('meta[property="og:title"]', 'property', 'og:title', head.title);
  setMeta('meta[property="og:description"]', 'property', 'og:description', head.description);
  setMeta('meta[property="og:url"]', 'property', 'og:url', head.canonical ? absolute(head.canonical) : undefined);
  setMeta('meta[property="og:locale"]', 'property', 'og:locale', LANG_META[lang].ogLocale);
  let canon = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (head.canonical) {
    if (!canon) {
      canon = document.createElement('link');
      canon.rel = 'canonical';
      document.head.appendChild(canon);
    }
    canon.href = absolute(head.canonical);
  } else canon?.remove();
  document.head.querySelectorAll('link[rel="alternate"][hreflang]').forEach((n) => n.remove());
  for (const a of head.alternates ?? []) {
    const l = document.createElement('link');
    l.rel = 'alternate';
    l.hreflang = a.hreflang;
    l.href = absolute(a.href);
    document.head.appendChild(l);
  }
}

export { LANGS };
