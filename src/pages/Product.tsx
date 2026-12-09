import { useEffect, useRef, useState } from 'react';
import type { HeadCtx, PageProps, ProductData } from '../lib/types';
import { useI18n } from '../app/I18n';
import { useShell } from '../app/ShellContext';
import { breadcrumbLd } from '../app/head';
import { absolute, localize } from '../lib/paths';
import { fmt } from '../i18n';
import { Brackets } from '../components/Brackets';
import { IconArrow, IconDownload } from '../components/Icons';
import { EnquiryForm } from '../components/EnquiryForm';
import { Lightbox, type LightboxImage } from '../components/Lightbox';
import { NoScriptContact } from '../components/NoScriptContact';

export function head({ s, lang, path, data }: HeadCtx<ProductData>) {
  if (data.template) return { title: '', slot: true };
  const title = fmt(s.seo.product.title, { name: data.name, category: data.category.name });
  return {
    title,
    description: data.summary || title,
    ogType: 'product',
    ogImage: data.image ? absolute(data.image.src) : undefined,
    jsonLd: [
      breadcrumbLd([
        { name: s.common.nav.home, path: localize('/', lang) },
        { name: s.common.nav.products, path: localize('/products/', lang) },
        { name: data.category.name, path: `${localize('/products/', lang)}#${data.category.slug}` },
        { name: data.name, path },
      ]),
      {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: data.name,
        description: data.summary || undefined,
        image: data.image ? [absolute(data.image.src)] : undefined,
        sku: data.sku ?? undefined,
        category: data.category.name,
        brand: { '@type': 'Brand', name: 'ERGLON' },
        url: absolute(path),
      },
    ],
  };
}

const TEMPLATE_HIGHLIGHTS = ['%%HL1%%', '%%HL2%%', '%%HL3%%', '%%HL4%%', '%%HL5%%', '%%HL6%%'];

export default function Product({ data }: PageProps<ProductData>) {
  const { s, lang } = useI18n();
  const shell = useShell();
  const p = data;
  const tpl = !!p.template;
  const L = (x: string) => localize(x, lang);
  const details = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ images: LightboxImage[]; index: number } | null>(null);
  // Published pages hydrate from PHP's HTML, which has no quote form (the template is the same for every product):
  // the form appears once the page is live.
  const [live, setLive] = useState(false);
  useEffect(() => setLive(true), []);

  // The details block is PHP's HTML; its interactive parts are wired here by delegation.
  useEffect(() => {
    const el = details.current;
    if (!el || tpl) return;
    const onClick = (e: MouseEvent) => {
      const t = e.target as Element;
      const item = t.closest<HTMLAnchorElement>('[data-gallery-item]');
      if (item && el.contains(item)) {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        const all = [...el.querySelectorAll<HTMLAnchorElement>('[data-gallery-item]')];
        const images = all.map((a) => {
          const img = a.querySelector('img');
          return { src: a.href, alt: img?.alt ?? '', w: Number(a.dataset.w) || 1600, h: Number(a.dataset.h) || 1600 };
        });
        setBox({ images, index: Math.max(0, all.indexOf(item)) });
        return;
      }
      const play = t.closest<HTMLButtonElement>('[data-video-play]');
      if (play && el.contains(play)) {
        const frame = play.closest<HTMLElement>('[data-video]');
        const src = frame?.dataset.video;
        if (!frame || !src || !/^https:\/\/(www\.youtube-nocookie\.com|player\.vimeo\.com)\//.test(src)) return;
        const iframe = document.createElement('iframe');
        iframe.src = src + (src.includes('?') ? '&' : '?') + 'autoplay=1';
        iframe.title = frame.dataset.title || s.product.videoPlay;
        iframe.allow = 'autoplay; fullscreen; picture-in-picture';
        iframe.allowFullscreen = true;
        iframe.loading = 'lazy';
        frame.replaceChildren(iframe);
        iframe.focus();
        return;
      }
      const doc = t.closest<HTMLButtonElement>('[data-doc-request]');
      if (doc && el.contains(doc)) {
        e.preventDefault();
        shell.openDialog({
          kind: 'docs',
          title: s.product.docsTitle,
          lead: `${doc.dataset.docTitle ?? ''} · ${p.name}. ${s.product.docsLead}`,
          extra: { product: p.slug, document: doc.dataset.docId ?? '' },
        });
      }
    };
    el.addEventListener('click', onClick);
    return () => el.removeEventListener('click', onClick);
  }, [tpl, p.slug, p.name, s, shell]);

  useEffect(() => {
    const el = details.current;
    if (!el || tpl) return;
    let cleanup = () => {};
    let alive = true;
    void import('../motion/productMotion').then((m) => {
      if (alive) cleanup = m.productMotion(el);
    });
    return () => {
      alive = false;
      cleanup();
    };
  }, [tpl, p.slug]);

  const highlights = tpl ? TEMPLATE_HIGHLIGHTS : p.highlights;
  const catHref = `${L('/products/')}#${p.category.slug}`;

  return (
    <>
      <section className="product-hero grid-bg" aria-labelledby="product-title">
        <div className="container product-hero__grid">
          <div className="product-hero__text">
            <nav className="crumbs" aria-label={s.common.breadcrumb}>
              <ol>
                <li>
                  <a href={L('/')}>{s.product.home}</a>
                </li>
                <li>
                  <a href={L('/products/')}>{s.product.products}</a>
                </li>
                <li>
                  <a href={catHref}>{p.category.name}</a>
                </li>
                <li aria-current="page">{p.name}</li>
              </ol>
            </nav>
            <p className="eyebrow">{p.category.name}</p>
            <h1 id="product-title" className="display-1 product-hero__title" tabIndex={-1}>
              {p.name}
            </h1>
            <p className="lead product-hero__summary">{p.summary}</p>
            {highlights.length > 0 && (
              <ul className="chips product-hero__chips">
                {highlights.map((h, i) => (
                  <li key={i} className="chip">
                    {h}
                  </li>
                ))}
              </ul>
            )}
            <div className="product-hero__actions">
              <a className="btn btn--primary lock" href="#quote">
                {s.common.actions.requestQuote}
                <IconArrow className="arrow" width={18} height={18} />
                <Brackets />
              </a>
              {/* PHP fills the slot with the same link (Render::heroActions); one text node in the label, as PHP writes it. */}
              {tpl ? (
                <span className="product-hero__slot" dangerouslySetInnerHTML={{ __html: '<!--slot:actions-->' }} />
              ) : (
                <span className="product-hero__slot">
                  {p.datasheet && (
                    <a className="btn btn--ghost lock" href={p.datasheet.href} download>
                      <IconDownload width={18} height={18} />
                      {s.common.actions.download}
                      <span className="sr-only">{`: ${p.datasheet.title}`}</span>
                      <Brackets />
                    </a>
                  )}
                </span>
              )}
            </div>
          </div>
          <div className="product-hero__media">
            <div className="plate product-hero__plate lock is-locked">
              {p.image ? (
                <img
                  src={p.image.src}
                  srcSet={p.image.srcset || undefined}
                  sizes="(min-width: 1024px) 44vw, 92vw"
                  alt={p.image.alt}
                  width={p.image.w}
                  height={p.image.h}
                  decoding="sync"
                  fetchPriority="high"
                />
              ) : (
                // The same mark as Publisher::NO_IMAGE.
                <span className="product-hero__noimg mono" aria-hidden="true">
                  ERGLON
                </span>
              )}
              <Brackets variant="always" />
            </div>
          </div>
        </div>
      </section>

      <div ref={details} className="product-details" data-details="" dangerouslySetInnerHTML={{ __html: p.detailsHtml }} />

      <section id="quote" className="section quote surface-night" aria-labelledby="quote-title">
        <div className="container quote__grid">
          <div>
            <p className="eyebrow eyebrow--heat">{p.name}</p>
            <h2 id="quote-title" className="display-2">
              {s.product.quoteTitle}
            </h2>
            <p className="lead" style={{ marginTop: 20 }}>
              {s.product.quoteLead}
            </p>
          </div>
          <div className="panel">
            <div className="needs-js">{!tpl && live && <EnquiryForm kind="quote" extra={{ product: p.slug }} idPrefix="quote" />}</div>
            <NoScriptContact />
          </div>
        </div>
      </section>

      {box && <Lightbox images={box.images} start={box.index} onClose={() => setBox(null)} />}
    </>
  );
}
