import type { HeadCtx, PageProps } from '../lib/types';
import { useI18n } from '../app/I18n';
import { breadcrumbLd } from '../app/head';
import { markdownToHtml, inline } from '../lib/markdown';
import { CEO } from '../content/ceo';
import { Picture, type ImageName } from '../components/Picture';
import { EnquiryForm } from '../components/EnquiryForm';
import { Brackets } from '../components/Brackets';
import { IconDownload, IconLinkedin, IconMail, IconPhone, IconPin } from '../components/Icons';
import { NoScriptContact } from '../components/NoScriptContact';

export function head({ path }: HeadCtx) {
  return {
    title: CEO.meta.title,
    description: CEO.meta.description,
    ogType: 'profile',
    jsonLd: [
      breadcrumbLd([{ name: 'Home', path: '/' }, { name: CEO.name, path }]),
      {
        '@context': 'https://schema.org',
        '@type': 'Person',
        name: 'George Stantchev',
        honorificPrefix: 'Dr.',
        jobTitle: 'CEO',
        worksFor: { '@id': 'https://erglon.com/#organization' },
        email: `mailto:${CEO.email}`,
        telephone: '+16022848038',
        address: { '@type': 'PostalAddress', addressLocality: 'Phoenix', addressRegion: 'AZ' },
        sameAs: [CEO.linkedin],
      },
    ],
  };
}

const IconWhatsapp = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true" focusable="false">
    <path d="M12 2.5a9.5 9.5 0 0 0-8.2 14.3L2.5 21.5l4.8-1.3A9.5 9.5 0 1 0 12 2.5zm0 17.3c-1.5 0-2.9-.4-4.1-1.1l-.3-.2-2.9.8.8-2.8-.2-.3A7.8 7.8 0 1 1 12 19.8zm4.3-5.8c-.2-.1-1.4-.7-1.6-.8-.2-.1-.4-.1-.5.1l-.7.9c-.1.2-.3.2-.5.1a6.4 6.4 0 0 1-3.2-2.8c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.7-1.7c-.2-.5-.4-.4-.5-.4h-.5a.9.9 0 0 0-.7.3 2.8 2.8 0 0 0-.9 2.1 4.9 4.9 0 0 0 1 2.6 11.2 11.2 0 0 0 4.3 3.8c1.6.7 2.2.7 3 .6.5-.1 1.4-.6 1.6-1.1.2-.6.2-1 .1-1.1l-.4-.2z" />
  </svg>
);
const IconMessenger = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true" focusable="false">
    <path d="M12 2.5C6.6 2.5 2.5 6.4 2.5 11.6c0 2.7 1.1 5.1 2.9 6.7v3.2l3-1.6c1.1.3 2.3.5 3.6.5 5.4 0 9.5-3.9 9.5-9.1S17.4 2.5 12 2.5zm1 12.2-2.4-2.6-4.7 2.6 5.2-5.5 2.5 2.6 4.6-2.6-5.2 5.5z" />
  </svg>
);

export default function Ceo(_props: PageProps) {
  const { s } = useI18n();
  return (
    <>
      <section className="ceo grid-bg" aria-labelledby="ceo-title">
        <div className="container ceo__grid">
          <div className="ceo__portrait lock is-locked">
            <Picture name="ceo-portrait" alt={`${CEO.name}, CEO of Erglon Group LTD`} sizes="(min-width: 1024px) 40vw, 90vw" priority />
            <Brackets variant="always" />
          </div>
          <div className="ceo__card">
            <p className="eyebrow">{CEO.tagline}</p>
            <h1 id="ceo-title" className="display-1" tabIndex={-1}>
              {CEO.name}
            </h1>
            <ul className="ceo__facts">
              <li>{CEO.role}</li>
              <li>
                <a href={CEO.locationHref} target="_blank" rel="noopener noreferrer">
                  <IconPin width={18} height={18} />
                  {CEO.location}
                  <span className="sr-only"> {s.common.newTab}</span>
                </a>
              </li>
              <li>
                <a href={`mailto:${CEO.email}`}>
                  <IconMail width={18} height={18} />
                  E-mail: {CEO.email}
                </a>
              </li>
              <li>
                <a href={CEO.phoneHref}>
                  <IconPhone width={18} height={18} />
                  Phone: {CEO.phoneDisplay}
                </a>
              </li>
            </ul>
            <ul className="social ceo__links">
              <li>
                <a href={CEO.linkedin} target="_blank" rel="noopener noreferrer" aria-label={`LinkedIn ${s.common.newTab}`}>
                  <IconLinkedin />
                </a>
              </li>
              <li>
                <a href={CEO.whatsapp} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${s.common.newTab}`}>
                  <IconWhatsapp />
                </a>
              </li>
              <li>
                <a href={CEO.messenger} target="_blank" rel="noopener noreferrer" aria-label={`Messenger ${s.common.newTab}`}>
                  <IconMessenger />
                </a>
              </li>
            </ul>
            <div className="ceo__bio prose">
              {CEO.bio.map((p, i) => (
                <p key={i} dangerouslySetInnerHTML={{ __html: inline(p) }} />
              ))}
            </div>
            <p>
              <a className="btn btn--primary lock" href={CEO.vcf} download="george-stantchev.vcf">
                <IconDownload width={18} height={18} />
                {CEO.saveContact}
                <Brackets />
              </a>
            </p>
          </div>
        </div>
      </section>

      <section className="section section--tight ceo__company surface-night" aria-label="Erglon Group LTD">
        <div className="container container--narrow prose" dangerouslySetInnerHTML={{ __html: markdownToHtml(CEO.company) }} />
      </section>

      <section className="section ceo__contact" aria-labelledby="ceo-form-title">
        <div className="container ceo__contact-grid">
          <div>
            <h2 id="ceo-form-title" className="display-2">
              {CEO.formTitle}
            </h2>
            <h3 className="mono ceo__partners-title">{CEO.partnersTitle}</h3>
            <ul className="ceo__partners">
              {CEO.partners.map((p) => (
                <li key={p.name}>
                  <a href={p.href} target="_blank" rel="noopener noreferrer">
                    <Picture name={p.img as ImageName} alt={`${p.name} (${new URL(p.href).hostname}) ${s.common.newTab}`} sizes="250px" />
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <div className="panel">
            <div className="needs-js">
              <EnquiryForm kind="ceo" idPrefix="ceo" />
            </div>
            <NoScriptContact />
          </div>
        </div>
      </section>
    </>
  );
}
