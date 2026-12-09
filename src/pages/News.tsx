import { useState } from 'react';
import type { HeadCtx, HeadData, NewsData, PageProps } from '../lib/types';
import { useI18n } from '../app/I18n';
import { useNav } from '../app/App';
import { breadcrumbLd } from '../app/head';
import { localize } from '../lib/paths';

export function head({ s, lang, path, data }: HeadCtx<NewsData | null>): HeadData {
  if (data?.template) return { title: '', slot: true };
  return {
    title: s.seo.news.title,
    description: s.seo.news.description,
    jsonLd: [breadcrumbLd([{ name: s.common.nav.home, path: localize('/', lang) }, { name: s.common.nav.news, path }])],
  };
}

export default function News({ data }: PageProps<NewsData | null>) {
  const { s } = useI18n();
  const { navigate } = useNav();
  // No list on the server: the build's default page, which the app fills from the API. In the browser: the API
  // couldn't give one.
  const [server] = useState(() => typeof window === 'undefined');
  const n = s.news;
  return (
    <>
      <section className="page-hero grid-bg" aria-labelledby="news-title">
        <div className="container">
          <p className="eyebrow">{n.eyebrow}</p>
          <h1 id="news-title" className="display-1" tabIndex={-1}>
            {n.title}
          </h1>
          <p className="lead page-hero__lead">{n.lead}</p>
        </div>
      </section>
      <section className="section section--tight">
        <div className="container">
          {data ? (
            // PHP's list (the cards, or "No news yet."): read back from the page, or from /api/news.php.
            <div className="news-list" data-news="" dangerouslySetInnerHTML={{ __html: data.html }} />
          ) : server ? (
            <div className="news-list news-list--loading" aria-busy="true">
              <p className="muted">{s.common.loading}</p>
            </div>
          ) : (
            <div className="news-list news-list--down" role="status">
              <p className="lead">{n.unavailable}</p>
              <p className="news-list__actions">
                <button type="button" className="btn btn--primary" onClick={() => navigate(location.href, { replace: true })}>
                  {s.common.retry}
                </button>
              </p>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
