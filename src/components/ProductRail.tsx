import { useEffect, useState } from 'react';
import { useI18n } from '../app/I18n';
import { localize } from '../lib/paths';
import type { CatalogData } from '../lib/types';
import { IconArrow } from './Icons';

/** A category's product cards, fetched after hydration into a space with reserved height. */
export function ProductRail({ category, title }: { category: string; title: string }) {
  const { s, lang } = useI18n();
  const [html, setHtml] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch(`/api/catalog.php?lang=${lang}`, { headers: { accept: 'application/json' } })
      .then((r) => (r.ok ? (r.json() as Promise<CatalogData>) : Promise.reject(new Error(String(r.status)))))
      .then((d) => {
        if (!alive) return;
        const cat = d.categories.find((c) => c.slug === category);
        if (cat?.cardsHtml) setHtml(cat.cardsHtml);
        else setFailed(true);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [category, lang]);
  return (
    <section className="section section--tight rail" aria-labelledby={`rail-${category}`}>
      <div className="container">
        <div className="rail__head">
          <h2 id={`rail-${category}`} className="display-3">
            {title}
          </h2>
          <a className="text-link" href={`${localize('/products/', lang)}#${category}`}>
            {s.common.actions.viewAll}
            <IconArrow className="arrow" width={16} height={16} />
          </a>
        </div>
        <div className="rail__body" aria-busy={html === null && !failed}>
          {html !== null ? (
            // cardsHtml is a whole list (Render::cards): wrapped in a <div>, never in another list.
            <div className="pub-rail" dangerouslySetInnerHTML={{ __html: html }} />
          ) : failed ? (
            <p className="muted rail__fallback">
              <a className="link" href={`${localize('/products/', lang)}#${category}`}>
                {s.common.actions.viewAll}
              </a>
            </p>
          ) : (
            <div className="rail__placeholder" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
