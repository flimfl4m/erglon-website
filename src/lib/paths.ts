import { DEFAULT_LANG, isLang, type Lang } from './langs';

export const SITE_URL = 'https://erglon.com';

/** Collapse slashes, drop index.html, make sure the path ends with a slash (files excepted). */
export function normalizePath(pathname: string): string {
  let p = pathname || '/';
  try {
    p = decodeURI(p);
  } catch {
    /* keep as is */
  }
  p = p.replace(/\/{2,}/g, '/').replace(/\/index\.html?$/i, '/');
  if (!p.startsWith('/')) p = '/' + p;
  if (!p.endsWith('/') && !/\.[a-z0-9]{2,5}$/i.test(p)) p += '/';
  return p;
}

/** '/fr/about-us/' -> { lang: 'fr', rest: '/about-us/' } */
export function splitLang(pathname: string): { lang: Lang; rest: string } {
  const p = normalizePath(pathname);
  const m = /^\/([a-z]{2})(\/.*)$/.exec(p);
  if (m && isLang(m[1]) && m[1] !== DEFAULT_LANG) return { lang: m[1], rest: m[2] };
  return { lang: DEFAULT_LANG, rest: p };
}

/** '/about-us/' + 'fr' -> '/fr/about-us/' (hash and query kept). */
export function localize(rest: string, lang: Lang): string {
  if (lang === DEFAULT_LANG) return rest;
  return '/' + lang + (rest.startsWith('/') ? rest : '/' + rest);
}

export function absolute(path: string): string {
  return SITE_URL + path;
}
