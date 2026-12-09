import { useEffect, useRef, useState } from 'react';
import type { CatalogData, HeadCtx, PageProps } from '../lib/types';
import { useI18n } from '../app/I18n';
import { useNav } from '../app/App';
import { breadcrumbLd } from '../app/head';
import { localize } from '../lib/paths';
import { SITE } from '../content/site';
import { Brackets } from '../components/Brackets';
import { IconDownload } from '../components/Icons';
import { CtaBand } from '../components/CtaBand';
import { applyFilter } from '../motion/catalogFilter';

const flip = () => import('../motion/catalogFlip');

export function head({ s, lang, path, data }: HeadCtx<CatalogData | null>) {
  return {
    title: s.seo.products.title,
    description: s.seo.products.description,
    slot: data?.template ? true : undefined,
    jsonLd: [breadcrumbLd([{ name: s.common.nav.home, path: localize('/', lang) }, { name: s.common.nav.products, path }])],
  };
}

export default function Products({ data }: PageProps<CatalogData | null>) {
  const { s } = useI18n();
  const { navigate } = useNav();
  const p = s.products;
  const box = useRef<HTMLDivElement>(null);
  const [server] = useState(() => typeof window === 'undefined');

  // Chips filter the grid; the hash tracks the category (and works as plain anchors without JavaScript).
  useEffect(() => {
    const el = box.current;
    if (!el || !data || data.template) return;
    const fromHash = () => {
      const id = decodeURIComponent(location.hash.slice(1));
      const known = !!id && !!el.querySelector(`[data-cat="${CSS.escape(id)}"]`);
      applyFilter(el, known ? id : 'all');
    };
    fromHash();
    const motion = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Flip loads when a pointer or the keyboard reaches the chips, so it is usually there by the click.
    const warm = (e: Event) => {
      if (motion() && (e.target as Element).closest?.('a[data-filter]')) void flip();
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element).closest<HTMLAnchorElement>('a[data-filter]');
      if (!a || !el.contains(a)) return;
      e.preventDefault();
      const f = a.dataset.filter || 'all';
      if (motion()) {
        void flip()
          .then((m) => m.filterAnimated(el, f))
          .catch(() => applyFilter(el, f));
      } else applyFilter(el, f);
      history.replaceState(history.state, '', f === 'all' ? location.pathname : `#${f}`);
    };
    el.addEventListener('click', onClick);
    el.addEventListener('pointerover', warm, { passive: true });
    el.addEventListener('focusin', warm);
    window.addEventListener('hashchange', fromHash);
    return () => {
      el.removeEventListener('click', onClick);
      el.removeEventListener('pointerover', warm);
      el.removeEventListener('focusin', warm);
      window.removeEventListener('hashchange', fromHash);
    };
  }, [data]);

  return (
    <>
      <section className="page-hero products-hero grid-bg" aria-labelledby="products-title">
        <div className="container products-hero__grid">
          <div>
            <p className="eyebrow">{p.eyebrow}</p>
            <h1 id="products-title" className="display-1" tabIndex={-1}>
              {p.title}
            </h1>
            <p className="lead page-hero__lead">{p.lead}</p>
          </div>
          <a className="catalog-pdf lock" href={SITE.catalogPdf} download="erglon-component-catalog.pdf">
            <IconDownload width={22} height={22} />
            <span>
              <span className="catalog-pdf__title">{p.catalogPdf}</span>
              <span className="catalog-pdf__meta mono">{p.catalogPdfMeta}</span>
            </span>
            <Brackets />
          </a>
        </div>
      </section>

      <div className="catalog-wrap">
        {data ? (
          <div ref={box} className="catalog" data-catalog="" dangerouslySetInnerHTML={{ __html: data.html }} />
        ) : server ? (
          <div className="catalog catalog--loading" aria-busy="true">
            <div className="container">
              <p className="muted">{s.common.loading}</p>
              <div className="rail__placeholder" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
            </div>
          </div>
        ) : (
          <div className="catalog catalog--down container" role="status">
            <p className="lead">{s.common.catalogUnavailable}</p>
            <p className="catalog--down__actions">
              <a className="btn btn--ghost" href={SITE.phoneHref}>
                {SITE.phoneDisplay}
              </a>
              <a className="btn btn--ghost" href={`mailto:${SITE.email}`}>
                {SITE.email}
              </a>
              <button type="button" className="btn btn--primary" onClick={() => navigate(location.href, { replace: true })}>
                {s.common.retry}
              </button>
            </p>
          </div>
        )}
      </div>

      <CtaBand title={p.ctaTitle} text={p.ctaText} />
    </>
  );
}
