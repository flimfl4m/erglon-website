import type en from './en';
import type { Lang } from '../lib/langs';

export type Strings = typeof en;
export type Namespace = keyof Strings;

/**
 * Strings load in parts: every page needs the shell's (header, footer, forms, dialogs, page titles); the rest come
 * with the route that uses them (routes.ts `strings`). One file per namespace and language; vite.config.ts groups
 * the shell's into one file per language. The server renders with everything.
 */
export const SHELL_NAMESPACES: readonly Namespace[] = ['common', 'forms', 'errors', 'seo', 'contact'];
const ALL: readonly Namespace[] = ['common', 'home', 'core', 'about', 'products', 'product', 'notes', 'news', 'contact', 'forms', 'errors', 'legal', 'seo'];

const files = import.meta.glob<{ default: unknown }>(['./*/*.json', '!./*/php.json']);
const cache = new Map<Lang, Partial<Strings>>();

/**
 * The shell's strings plus `namespaces` (all of them when omitted). The object grows as pages need more; a page
 * reads only its own namespaces and the shell's, which is what `Strings` promises it.
 */
export async function loadStrings(lang: Lang, namespaces?: readonly Namespace[]): Promise<Strings> {
  const have = cache.get(lang) ?? {};
  const want = namespaces ? [...SHELL_NAMESPACES, ...namespaces] : ALL;
  const missing = [...new Set(want)].filter((ns) => !(ns in have));
  if (!missing.length) return have as Strings;
  const loaded = await Promise.all(
    missing.map(async (ns) => {
      const load = files[`./${lang}/${ns}.json`];
      if (!load) throw new Error(`no strings for ${lang}/${ns}`);
      return [ns, (await load()).default] as const;
    }),
  );
  const next = { ...(cache.get(lang) ?? {}), ...Object.fromEntries(loaded) } as Partial<Strings>;
  cache.set(lang, next);
  return next as Strings;
}

/** '{name} sent' + { name: 'X' } -> 'X sent' */
export function fmt(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
