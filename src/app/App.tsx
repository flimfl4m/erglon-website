import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Match } from '../routes';
import { matchPath } from '../routes';
import type { PageModule } from '../lib/types';
import type { Strings } from '../i18n';
import { loadStrings, fmt } from '../i18n';
import { I18nProvider } from './I18n';
import { Shell } from './Shell';
import { applyHead, completeHead } from './head';
import { NotFoundError, RedirectError } from '../lib/pageData';
import { localize } from '../lib/paths';
import type { Lang } from '../lib/langs';

export interface PageState {
  match: Match;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mod: PageModule<any>;
  data: unknown;
  strings: Strings;
  key: number;
}

interface NavOptions {
  replace?: boolean;
  pop?: boolean;
  /** The sheet already covers the page (a redirect or a 404 found while loading): keep it, don't sweep again. */
  covered?: boolean;
}

interface NavApi {
  match: Match;
  /** Languages this page has its own version in: the page module's langs(data) (posts), else the route's. */
  langs: readonly Lang[];
  navigate: (href: string, opts?: NavOptions) => void;
}

const NavCtx = createContext<NavApi | null>(null);

export function useNav(): NavApi {
  const v = useContext(NavCtx);
  if (!v) throw new Error('NavCtx missing');
  return v;
}

/** Links the router should handle: same origin, a page (not a file or an API), plain left click. */
function routableUrl(a: HTMLAnchorElement, e: MouseEvent): URL | null {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  if (a.target && a.target !== '_self') return null;
  if (a.hasAttribute('download') || a.hasAttribute('data-no-router')) return null;
  const raw = a.getAttribute('href');
  if (!raw || /^(mailto|tel|javascript):/i.test(raw)) return null;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin) return null;
  if (/^\/(api|files|uploads|admin|assets|private)\//.test(url.pathname)) return null;
  if (/\.[a-z0-9]{2,5}$/i.test(url.pathname)) return null;
  return url;
}

/**
 * An in-page link moves keyboard focus to its target, as the browser's own fragment navigation does (the router
 * handles these links itself, so the browser doesn't): "Skip to content", "Request a Quote" → the form. A target
 * that isn't focusable becomes focusable by script only; the scroll is the router's.
 */
function focusTarget(hash: string): void {
  let id = hash.slice(1);
  try {
    id = decodeURIComponent(id);
  } catch {
    /* keep */
  }
  const el = id ? document.getElementById(id) : null;
  if (!el) return;
  if (!el.matches('a[href], button, input, select, textarea, [tabindex]')) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
}

const scrollMemory = new Map<string, number>();

function currentKey(): string {
  const st = history.state as { k?: string } | null;
  return st?.k ?? 'init';
}

export function App({ initial }: { initial: PageState }) {
  const [state, setState] = useState(initial);
  const token = useRef(0);
  const live = useRef<HTMLDivElement>(null);

  const navigate = useCallback(async (href: string, opts: NavOptions = {}) => {
    const url = new URL(href, location.href);
    const m = matchPath(url.pathname);
    if (!m) {
      location.assign(url.href);
      return;
    }
    const my = ++token.current;
    if (!opts.pop) scrollMemory.set(currentKey(), window.scrollY);
    const { coverPage, revealPage } = await import('../motion/transitions');
    const covered = opts.covered ? Promise.resolve() : coverPage(opts.pop ? 'fade' : 'sweep');
    try {
      const [mod, strings, data] = await Promise.all([
        m.route.load(),
        loadStrings(m.lang, m.route.strings),
        m.route.data ? m.route.data(m) : Promise.resolve(undefined),
      ]);
      await covered;
      if (my !== token.current) return;
      if (!opts.pop) {
        const k = Math.random().toString(36).slice(2, 10);
        const target = m.path + url.search + url.hash;
        if (opts.replace) history.replaceState({ k }, '', target);
        else history.pushState({ k }, '', target);
      }
      flushSync(() => setState({ match: m, mod, data, strings, key: my }));
      const head = completeHead(mod.head({ lang: m.lang, path: m.path, rest: m.rest, params: m.params, data, s: strings }), m);
      applyHead(head, m.lang, m.path);
      const { afterNavigate } = await import('../motion/scroll');
      afterNavigate({ hash: url.hash, restore: opts.pop ? scrollMemory.get(currentKey()) : undefined });
      const h1 = document.querySelector<HTMLElement>('main h1');
      (h1 ?? document.getElementById('main'))?.focus({ preventScroll: true });
      if (live.current) live.current.textContent = fmt(strings.common.routeAnnounce, { title: head.title });
      revealPage(opts.pop ? 'fade' : 'sweep');
    } catch (err) {
      if (my !== token.current) return;
      if (err instanceof RedirectError || err instanceof NotFoundError) {
        // The next page loads under the same sheet and reveals once (the sheet doesn't lift and fall again). It
        // starts once the sheet is fully down, so nothing changes on screen while the sheet is still coming down.
        await covered;
        if (my !== token.current) return;
        // This address never got a history entry: the next page takes a new one, as after a click, unless this was
        // a replace, or Back/Forward, which already moved to this address's entry.
        const replace = opts.replace || opts.pop;
        void navigate(err instanceof RedirectError ? err.to : localize('/404/', m.lang), { replace, covered: true });
      } else {
        location.assign(url.href);
      }
    }
  }, []);

  useEffect(() => {
    if (!history.state || !(history.state as { k?: string }).k) {
      history.replaceState({ k: 'init' }, '', location.href);
    }
    history.scrollRestoration = 'manual';
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a');
      if (!a || !(a instanceof HTMLAnchorElement)) return;
      const url = routableUrl(a, e);
      if (!url) return;
      const samePage = url.pathname === location.pathname && url.search === location.search;
      if (samePage) {
        e.preventDefault();
        if (url.hash) {
          history.pushState(history.state, '', url.hash);
          void import('../motion/scroll').then(({ scrollToHash }) => scrollToHash(url.hash));
          focusTarget(url.hash);
        }
        return;
      }
      e.preventDefault();
      void navigate(url.href);
    };
    const onPop = () => {
      const url = new URL(location.href);
      if (url.pathname === document.documentElement.dataset.path) {
        void import('../motion/scroll').then(({ scrollToHash }) => (url.hash ? scrollToHash(url.hash) : undefined));
        return;
      }
      void navigate(location.href, { pop: true });
    };
    document.addEventListener('click', onClick);
    window.addEventListener('popstate', onPop);
    return () => {
      document.removeEventListener('click', onClick);
      window.removeEventListener('popstate', onPop);
    };
  }, [navigate]);

  useLayoutEffect(() => {
    document.documentElement.classList.remove('is-fallback');
  }, []);
  // The page is live (hydrated or rendered): the end-to-end tests wait for this.
  useEffect(() => {
    document.documentElement.dataset.app = 'live';
  }, []);

  const { match } = state;
  const Page = state.mod.default;
  // A post has a page in every language, but only some of them are its own version (the rest show the original).
  const langs = state.mod.langs?.(state.data) ?? match.route.langs;
  return (
    <NavCtx.Provider value={{ match, langs, navigate }}>
      <I18nProvider lang={match.lang} s={state.strings}>
        <Shell pageKey={state.key}>
          <Page key={state.key} lang={match.lang} path={match.path} rest={match.rest} params={match.params} data={state.data} />
        </Shell>
        <div ref={live} className="sr-only" aria-live="polite" aria-atomic="true" />
      </I18nProvider>
    </NavCtx.Provider>
  );
}
