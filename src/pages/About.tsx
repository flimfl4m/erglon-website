import type { HeadCtx, PageProps } from '../lib/types';
import { useI18n } from '../app/I18n';
import { breadcrumbLd } from '../app/head';
import { localize } from '../lib/paths';
import { Picture } from '../components/Picture';
import { FeedFrame } from '../components/Feed';
import { SectionHead, Isotherm } from '../components/Section';
import { CtaBand } from '../components/CtaBand';

export function head({ s, lang, path }: HeadCtx) {
  return {
    title: s.seo.about.title,
    description: s.seo.about.description,
    jsonLd: [breadcrumbLd([{ name: s.common.nav.home, path: localize('/', lang) }, { name: s.common.nav.about, path }])],
  };
}

export default function About(_props: PageProps) {
  const { s, lang } = useI18n();
  const a = s.about;
  return (
    <>
      <section className="page-hero page-hero--about grid-bg" aria-labelledby="about-title">
        <div className="container">
          <p className="eyebrow">{a.eyebrow}</p>
          <h1 id="about-title" className="display-1" tabIndex={-1}>
            {a.title}
          </h1>
          <p className="lead page-hero__lead">{a.lead}</p>
        </div>
        <div className="container page-hero__media">
          <FeedFrame cap="EO/IR · LWIR" ratio="1920 / 640" className="feed--wide">
            <Picture name="operator-wide" alt={a.imageAlt} sizes="(min-width: 1360px) 1360px, 100vw" priority />
          </FeedFrame>
        </div>
      </section>

      <section className="section" aria-labelledby="expertise-title">
        <div className="container">
          <SectionHead index="01" id="expertise-title" title={a.expertise.eyebrow} />
          <ol className="expertise">
            {a.expertise.items.map((it, i) => (
              <li key={it.title} className="expertise__item" data-reveal="">
                <span className="expertise__idx mono" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <h3 className="h3">{it.title}</h3>
                <p>{it.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <Isotherm />

      <section className="section why-choose" aria-labelledby="why-choose-title">
        <div className="container why-choose__grid">
          <div>
            <p className="eyebrow">
              <span className="section-head__idx">02</span>
            </p>
            <h2 id="why-choose-title" className="display-2" data-split="">
              {a.why.eyebrow}
            </h2>
            <ul className="why-choose__list">
              {a.why.items.map((it) => (
                <li key={it.title} data-reveal="">
                  <h3 className="h4">{it.title}</h3>
                  <p>{it.text}</p>
                </li>
              ))}
            </ul>
          </div>
          <div className="why-choose__media">
            <FeedFrame cap="ERGLON · OEM" ratio="1200 / 630">
              <Picture name="about-products" alt={a.imageAlt} sizes="(min-width: 1024px) 45vw, 90vw" />
            </FeedFrame>
            <FeedFrame cap="ERGLON · R&D" ratio="1000 / 821" className="why-choose__second">
              <Picture name="about-engineering" alt={a.image2Alt} sizes="(min-width: 1024px) 32vw, 90vw" />
            </FeedFrame>
          </div>
        </div>
      </section>

      <section className="section vision surface-night" aria-labelledby="vision-title">
        <div className="vision__drift" aria-hidden="true">
          <Isotherm />
          <Isotherm />
        </div>
        <div className="container">
          <h2 id="vision-title" className="eyebrow eyebrow--heat">
            <span className="section-head__idx">03</span>
            {a.vision.eyebrow}
          </h2>
          <div className="vision__quotes">
            {a.vision.quotes.map((q, i) => (
              <blockquote key={i} className="vision__quote">
                <p data-split="">{q}</p>
              </blockquote>
            ))}
          </div>
        </div>
      </section>

      <CtaBand title={a.build.eyebrow} text={a.build.text} cta={a.build.cta} href={localize('/contact-us/', lang)} />
    </>
  );
}
