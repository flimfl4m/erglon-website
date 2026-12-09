import type { HeadCtx, PageProps } from '../lib/types';
import { useI18n } from '../app/I18n';
import { fmt } from '../i18n';
import { useShell } from '../app/ShellContext';
import { localize } from '../lib/paths';
import { SITE } from '../content/site';
import { Picture, type ImageName } from '../components/Picture';
import { FeedFrame, Tele } from '../components/Feed';
import { Brackets } from '../components/Brackets';
import { IconArrow, IconMail, IconPhone } from '../components/Icons';
import { Marquee } from '../components/Marquee';
import { SectionHead, Isotherm } from '../components/Section';
import { EnquiryForm } from '../components/EnquiryForm';
import { CoreStory } from '../components/home/CoreStory';
import { SensorFeed } from '../components/home/SensorFeed';
import { useEffect, useRef } from 'react';
import { NoScriptContact } from '../components/NoScriptContact';

const MARKETS: { key: 'uav' | 'cuas' | 'defense' | 'robotics' | 'oem'; img: ImageName }[] = [
  { key: 'uav', img: 'market-uav' },
  { key: 'cuas', img: 'market-cuas' },
  { key: 'defense', img: 'market-defense' },
  { key: 'robotics', img: 'market-robotics' },
  { key: 'oem', img: 'market-oem' },
];

const FEATURED: { key: 'p640' | 'p1280' | 'erg' | 'pixel' | 'npu'; img: ImageName; href?: string; plate: boolean }[] = [
  { key: 'p640', img: 'p640-front', href: '/product/truvision-640-pro/', plate: true },
  { key: 'p1280', img: 'p1280', href: '/product/truvision-1280-pro-max/', plate: true },
  { key: 'erg', img: 'erg1045', href: '/product/erg-1045/', plate: true },
  { key: 'pixel', img: 'pixel-lock', plate: false },
  { key: 'npu', img: 'npu-lock', plate: false },
];

export function head({ s, lang }: HeadCtx) {
  return {
    title: s.seo.home.title,
    description: s.seo.home.description,
    ogImage: `/og/home-${lang}.jpg`,
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        '@id': 'https://erglon.com/#website',
        name: 'ERGLON',
        url: 'https://erglon.com/',
        publisher: { '@id': 'https://erglon.com/#organization' },
      },
    ],
  };
}

export default function Home(_props: PageProps) {
  const { s, lang } = useI18n();
  const shell = useShell();
  const h = s.home;
  const L = (p: string) => localize(p, lang);
  const scroller = useRef<HTMLDivElement>(null);

  // The exploded core's full tier (motion/coreStage.ts decides whether it can run; three.js loads later still).
  useEffect(() => {
    const el = scroller.current;
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let off = () => {};
    let gone = false;
    void import('../motion/coreStage').then((m) => {
      if (!gone) off = m.initCoreStage(el);
    });
    return () => {
      gone = true;
      off();
    };
  }, []);

  return (
    <>
      <div className="core-scroll" data-core-scroll="" ref={scroller}>
        <div className="core-track" aria-hidden="true" data-core-track="">
          <div className="core-stage" data-core-stage="">
            <div className="core-stage__bg" data-core-bg="" />
            <div className="core-stage__canvas" data-core-canvas="" />
            <svg className="core-stage__leaders" data-core-leaders="" />
            <p className="core-stage__cap mono" data-core-cap="">
              {s.core.caption}
            </p>
            <div className="core-stage__feed" data-core-feed="">
              <SensorFeed idPrefix="stage-feed" />
            </div>
          </div>
        </div>

        <section className="hero" aria-labelledby="hero-title">
          <div className="container hero__grid">
            <div className="hero__text">
              <p className="eyebrow">{h.hero.eyebrow}</p>
              <h1 id="hero-title" className="display-1 hero__title" tabIndex={-1}>
                {h.hero.title}
              </h1>
              <p className="hero__line">{h.hero.line}</p>
              <p className="hero__sub">{h.hero.sub}</p>
              <div className="hero__badges">
                <ul className="badges badges--strong">
                  {h.hero.badges1.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
                <ul className="badges">
                  {h.hero.badges2.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </div>
              <div className="hero__actions">
                <a className="btn btn--primary lock" href={`${L('/products/')}#thermal-cores`}>
                  {h.hero.ctaImaging}
                  <IconArrow className="arrow" width={18} height={18} />
                  <Brackets />
                </a>
                <a className="btn btn--ghost lock" href={L('/product/erg-1045/')}>
                  {h.hero.ctaErg}
                  <IconArrow className="arrow" width={18} height={18} />
                  <Brackets />
                </a>
              </div>
            </div>
            <div className="hero__visual" data-hero-visual="">
              <div className="hero__core lock" data-lock="">
                <Picture name="core-assembled" alt={s.core.assembledAlt} sizes="(min-width: 1024px) min(40vw, 560px), min(90vw, 560px)" priority />
                <Brackets />
                <span className="hero__tele hero__tele--a">
                  <Tele scramble>12 µm</Tele>
                </span>
                <span className="hero__tele hero__tele--b">
                  <Tele heat scramble>{'<20 mK NETD'}</Tele>
                </span>
              </div>
            </div>
          </div>
          <a className="hero__hint mono" href="#inside">
            <span className="hero__hint-line" aria-hidden="true" />
            {h.hero.scrollHint}
          </a>
        </section>

        <div className="spec-strip">
          <Marquee items={h.strip.items} label={h.strip.label} />
        </div>

        <CoreStory />
      </div>

      <section className="section built-for" aria-labelledby="built-title">
        <div className="container">
          <SectionHead eyebrow={h.builtFor.eyebrow} index="02" id="built-title" title={h.builtFor.title} />
          <ul className="built-for__grid" data-tune="">
            {MARKETS.map((m, i) => (
              <li key={m.key} data-reveal="">
                <FeedFrame cap={`${h.builtFor.feed} ${String(i + 1).padStart(2, '0')}`} ratio="200 / 133" label={h.builtFor.items[m.key]}>
                  <Picture name={m.img} alt="" sizes="(min-width: 1024px) 18vw, (min-width: 600px) 30vw, 90vw" />
                </FeedFrame>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <Isotherm />

      <section className="section featured" id="featured" aria-labelledby="featured-title">
        <div className="container">
          <SectionHead eyebrow={h.featured.eyebrow} index="03" id="featured-title" title={h.featured.title} />
          <ul className="featured__grid">
            {FEATURED.map((f) => {
              const c = h.featured.cards[f.key];
              return (
                <li key={f.key} className={`card featured-card lock featured-card--${f.key}`} data-reveal="">
                  <div className={f.plate ? 'plate featured-card__media' : 'feed featured-card__media featured-card__media--feed'}>
                    <Picture name={f.img} alt={c.alt} sizes="(min-width: 1180px) 26vw, (min-width: 700px) 45vw, 90vw" />
                    {!f.plate && (
                      <span className="featured-card__lockbox" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                        <i />
                      </span>
                    )}
                  </div>
                  <div className="featured-card__body">
                    <h3 className="h3">{c.name}</h3>
                    <p className="featured-card__lead">{c.lead}</p>
                    <ul className="points">
                      {c.points.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                    {f.href && (
                      <a className="text-link card__stretch featured-card__link" href={L(f.href)}>
                        {s.common.actions.learnMore}
                        <span className="sr-only">{fmt(s.common.labelled, { label: '', value: c.name })}</span>
                        <IconArrow className="arrow" width={16} height={16} />
                      </a>
                    )}
                  </div>
                  <Brackets />
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="section software surface-night grid-bg" aria-labelledby="software-title">
        <div className="container software__grid">
          <div>
            <p className="eyebrow">
              <span className="section-head__idx">04</span>
              {h.software.eyebrow}
            </p>
            <h2 id="software-title" className="display-2" data-split="">
              {h.software.title}
            </h2>
            <p className="lead" style={{ marginTop: 24 }}>
              {h.software.body}
            </p>
            <p style={{ marginTop: 32 }}>
              <a className="btn btn--primary lock" href={`${L('/contact-us/')}?topic=software`}>
                {h.software.cta}
                <IconArrow className="arrow" width={18} height={18} />
                <Brackets />
              </a>
            </p>
          </div>
          <ol className="software__list">
            {h.software.items.map((it, i) => (
              <li key={it.title} data-reveal="">
                <span className="software__idx mono" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className="software__title">{it.title}</span>
                <span className="software__text">{it.text}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section why" aria-labelledby="why-title">
        <div className="container">
          <SectionHead eyebrow={h.why.eyebrow} index="05" id="why-title" title={h.why.title} lead={h.why.body} split />
          <ol className="why__line" data-why-line="">
            {h.why.items.map((it, i) => (
              <li key={it}>
                <span className="why__dot" aria-hidden="true" />
                <span className="why__idx mono" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className="why__label">{it}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section build surface-night" id="build" aria-labelledby="build-title">
        <div className="container build__grid">
          <div className="build__intro">
            <p className="eyebrow eyebrow--heat">
              <span className="section-head__idx">06</span>
              {h.build.eyebrow}
            </p>
            <h2 id="build-title" className="display-2" data-split="">
              {h.build.title}
            </h2>
            <p className="lead" style={{ marginTop: 24 }}>
              {h.build.body}
            </p>
            <ul className="build__contact">
              <li>
                <a href={SITE.phoneHref}>
                  <IconPhone width={18} height={18} />
                  {SITE.phoneDisplay}
                </a>
              </li>
              <li>
                <a href={`mailto:${SITE.email}`}>
                  <IconMail width={18} height={18} />
                  {SITE.email}
                </a>
              </li>
            </ul>
            <p className="build__support">
              <a
                className="text-link"
                href={L('/contact-us/')}
                onClick={(e) => {
                  if (shell.openSupport()) e.preventDefault();
                }}
              >
                {s.common.nav.cta}
                <IconArrow className="arrow" width={16} height={16} />
              </a>
            </p>
          </div>
          <div className="build__form panel">
            <div className="needs-js">
              <EnquiryForm kind="inquiry" idPrefix="home-inquiry" />
            </div>
            <NoScriptContact />
          </div>
        </div>
      </section>
    </>
  );
}

/** Without JavaScript the forms are hidden; this says how to reach the business instead. */
