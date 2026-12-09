import { useEffect, useState } from 'react';
import type { HeadCtx, PageProps } from '../lib/types';
import { useI18n } from '../app/I18n';
import { breadcrumbLd } from '../app/head';
import { localize } from '../lib/paths';
import { SITE } from '../content/site';
import { Social } from '../components/Social';
import { EnquiryForm } from '../components/EnquiryForm';
import { Brackets } from '../components/Brackets';
import { IconExternal, IconMail, IconPhone, IconPin } from '../components/Icons';
import { NoScriptContact } from '../components/NoScriptContact';

export function head({ s, lang, path }: HeadCtx) {
  return {
    title: s.seo.contact.title,
    description: s.seo.contact.description,
    jsonLd: [breadcrumbLd([{ name: s.common.nav.home, path: localize('/', lang) }, { name: s.common.nav.contact, path }])],
  };
}

export default function Contact(_props: PageProps) {
  const { s } = useI18n();
  const c = s.contact;
  const [topic, setTopic] = useState<string | undefined>();
  const [unsubscribed, setUnsubscribed] = useState(false);

  // Query parameters are read after hydration so the server and client markup always match.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const t = q.get('topic');
    if (t && t in s.forms.questionTypes) setTopic(t);
    else if (t === 'software') setTopic('technology');
    if (q.get('unsubscribed') === '1') setUnsubscribed(true);
  }, [s]);

  return (
    <section className="page-hero contact grid-bg" aria-labelledby="contact-title">
      <div className="container contact__grid">
        <div className="contact__info">
          <p className="eyebrow">{c.eyebrow}</p>
          <h1 id="contact-title" className="display-1" tabIndex={-1}>
            {c.title}
          </h1>
          <p className="lead">{c.lead}</p>
          {unsubscribed && (
            <p className="notice" role="status">
              {c.unsubscribed}
            </p>
          )}
          <dl className="contact__list">
            <div>
              <dt className="mono">{s.common.contact.phoneLabel}</dt>
              <dd>
                <a className="contact__big" href={SITE.phoneHref}>
                  <IconPhone width={22} height={22} />
                  {SITE.phoneDisplay}
                </a>
              </dd>
            </div>
            <div>
              <dt className="mono">{s.common.contact.emailLabel}</dt>
              <dd>
                <a className="contact__big" href={`mailto:${SITE.email}`}>
                  <IconMail width={22} height={22} />
                  {SITE.email}
                </a>
              </dd>
            </div>
            <div>
              <dt className="mono">{s.common.contact.addressLabel}</dt>
              <dd>
                <address className="contact__address">
                  {s.common.contact.addressLines.map((l) => (
                    <span key={l}>{l}</span>
                  ))}
                </address>
                <a className="text-link" href={SITE.mapUrl} target="_blank" rel="noopener noreferrer">
                  {s.common.actions.openMap}
                  <IconExternal width={16} height={16} />
                  <span className="sr-only"> {s.common.newTab}</span>
                </a>
              </dd>
            </div>
          </dl>
          <LocationPlate label={c.plateLabel} />
          <div style={{ marginTop: 28 }}>
            <h2 className="sr-only">{s.common.footer.follow}</h2>
            <Social />
          </div>
        </div>
        <div className="contact__form panel lock" data-lock="">
          <h2 className="display-3">{c.formTitle}</h2>
          <div className="needs-js" style={{ marginTop: 24 }}>
            <EnquiryForm kind="contact" idPrefix="contact" presetTopic={topic} />
          </div>
          <NoScriptContact />
          <Brackets />
        </div>
      </div>
    </section>
  );
}

/** A drawn location plate instead of an embedded map: Bulgaria's outline is not drawn, only a reticle on a grid. */
function LocationPlate({ label }: { label: string }) {
  return (
    <figure className="loc-plate" aria-hidden="true">
      <svg viewBox="0 0 360 140" focusable="false">
        <g stroke="rgba(140,155,176,0.18)" strokeWidth="0.5">
          {Array.from({ length: 15 }, (_, i) => (
            <path key={`v${i}`} d={`M${i * 24 + 12} 0V140`} />
          ))}
          {Array.from({ length: 6 }, (_, i) => (
            <path key={`h${i}`} d={`M0 ${i * 24 + 10}H360`} />
          ))}
        </g>
        <g fill="none" stroke="rgba(6,217,250,0.35)">
          <circle cx="180" cy="70" r="46" />
          <circle cx="180" cy="70" r="26" />
        </g>
        <g stroke="#ec8b34" strokeWidth="1.5" fill="none">
          <path d="M166 56h-6v6M194 56h6v6M194 84h6v-6M166 84h-6v-6" />
        </g>
        <circle cx="180" cy="70" r="3" fill="#ec8b34" />
      </svg>
      <figcaption className="mono">
        <IconPin width={14} height={14} />
        {label}
      </figcaption>
    </figure>
  );
}
