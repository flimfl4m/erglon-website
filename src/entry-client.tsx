import { createRoot, hydrateRoot } from 'react-dom/client';
import { App, type PageState } from './app/App';
import { matchPath } from './routes';
import { loadStrings } from './i18n';
import { NotFoundError, RedirectError, UnavailableError } from './lib/pageData';
import { localize, splitLang } from './lib/paths';
import { applyHead, completeHead } from './app/head';
import './styles/main.css';

async function start(): Promise<void> {
  const html = document.documentElement;
  const rootEl = document.getElementById('root');
  if (!rootEl) return;
  const match = matchPath(location.pathname);
  if (!match) {
    // The 404 page in the address's language, as the inline guard does (it sends such addresses there before the
    // app loads; this is for when it didn't run, as in dev).
    location.replace(localize('/404/', splitLang(location.pathname).lang));
    return;
  }
  let state: PageState;
  try {
    const [mod, strings, data] = await Promise.all([
      match.route.load(),
      loadStrings(match.lang, match.route.strings),
      match.route.data
        ? match.route.data(match).catch((e: unknown) => {
            // The server can't give the post now (database down, network, time limit), which is not a missing
            // page: pages/Post.tsx says so, offers a retry and keeps the page out of search engines.
            if (e instanceof UnavailableError) return null;
            throw e;
          })
        : Promise.resolve(undefined),
    ]);
    state = { match, mod, data, strings, key: 0 };
  } catch (e) {
    if (e instanceof RedirectError) return location.replace(e.to);
    if (e instanceof NotFoundError) return location.replace(localize('/404/', match.lang));
    throw e;
  }
  const hydrate = html.dataset.render === 'hydrate' && !html.classList.contains('is-fallback') && html.dataset.path === match.path;
  if (hydrate) {
    hydrateRoot(rootEl, <App initial={state} />, {
      onRecoverableError: (err) => console.error('Hydration problem:', err),
    });
  } else {
    // Fallback (an address with no file got another page's HTML): that page's title, canonical and hreflang
    // are wrong for this address. A replaced page (the build's catalogue page, until PHP publishes the real one)
    // already carries its own head. Published pages hydrate.
    if (html.classList.contains('is-fallback') || html.dataset.path !== match.path) {
      const { mod, data, strings } = state;
      applyHead(completeHead(mod.head({ lang: match.lang, path: match.path, rest: match.rest, params: match.params, data, s: strings }), match), match.lang, match.path);
    }
    // No manual clearing: React empties the container when it first commits, so the static HTML stays on screen
    // until the new tree replaces it (a blank frame otherwise; fallback mode hides #root by CSS meanwhile).
    createRoot(rootEl).render(<App initial={state} />);
  }
}

void start();
