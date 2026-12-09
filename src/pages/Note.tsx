import type { HeadCtx, PageProps } from '../lib/types';
import { useI18n } from '../app/I18n';
import { breadcrumbLd } from '../app/head';
import { localize } from '../lib/paths';
import { NoteIcon } from '../components/NoteIcons';
import { ProductRail } from '../components/ProductRail';
import { Brackets } from '../components/Brackets';
import { IconArrow } from '../components/Icons';

const isOled = (rest: string) => rest.startsWith('/oled');

export function head({ s, lang, path, rest }: HeadCtx) {
  const t = isOled(rest) ? s.seo.oled : s.seo.processors;
  const name = isOled(rest) ? s.notes.oled.title : s.notes.processors.title;
  return {
    title: t.title,
    description: t.description,
    ogType: 'article',
    jsonLd: [
      breadcrumbLd([
        { name: s.common.nav.home, path: localize('/', lang) },
        { name: s.common.nav.products, path: localize('/products/', lang) },
        { name, path },
      ]),
    ],
  };
}

export default function Note({ rest }: PageProps) {
  const { s, lang } = useI18n();
  const key = isOled(rest) ? 'oled' : 'processors';
  const n = s.notes[key];
  const category = key === 'oled' ? 'microdisplays' : 'edge-ai-processors';
  return (
    <>
      <section className="page-hero note-hero grid-bg" aria-labelledby="note-title">
        <div className="container note-hero__grid">
          <div>
            <p className="eyebrow">{s.notes.eyebrow}</p>
            <h1 id="note-title" className="display-1" tabIndex={-1}>
              {n.title}
            </h1>
          </div>
          <p className="lead">{n.intro}</p>
        </div>
      </section>
      <section className="section section--tight" aria-labelledby="note-points">
        <div className="container">
          <header className="section-head">
            <h2 id="note-points" className="display-2" data-split="">
              {n.pointsTitle}
            </h2>
            <p className="lead">{n.pointsLead}</p>
          </header>
          <ol className="note-points">
            {n.points.map((p, i) => (
              <li key={p.title} className="note-point lock" data-reveal="" data-lock="">
                <NoteIcon note={key} index={i} />
                <span className="note-point__idx mono" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <h3 className="h4">{p.title}</h3>
                <p>{p.text}</p>
                <Brackets />
              </li>
            ))}
          </ol>
          <p className="note-closing lead">{n.closing}</p>
          <p style={{ marginTop: 32 }}>
            <a className="btn btn--primary lock" href={localize('/contact-us/', lang)}>
              {s.notes.getQuote}
              <IconArrow className="arrow" width={18} height={18} />
              <Brackets />
            </a>
          </p>
        </div>
      </section>
      <ProductRail category={category} title={s.products.railTitle} />
    </>
  );
}
