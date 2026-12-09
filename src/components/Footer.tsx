import { useI18n } from '../app/I18n';
import { localize } from '../lib/paths';
import { fmt } from '../i18n';
import { BUILD_YEAR, SITE } from '../content/site';
import { Logo, LogoMark } from './Logo';
import { Social } from './Social';
import { NewsletterForm } from './NewsletterForm';
import { IconMail, IconPhone, IconPin } from './Icons';

export function Footer() {
  const { s, lang } = useI18n();
  const L = (p: string) => localize(p, lang);
  return (
    <footer className="site-footer">
      <LogoMark className="site-footer__mark" mono />
      <div className="container">
        <div className="site-footer__grid">
          <div className="site-footer__brand">
            <Logo title={s.common.brand} />
            <p className="site-footer__tagline">{s.common.footer.tagline}</p>
            <div style={{ marginTop: 24 }}>
              <h2 className="sr-only">{s.common.footer.follow}</h2>
              <Social />
            </div>
          </div>
          <div>
            <h2>{s.common.footer.contactTitle}</h2>
            <address>
              <a href={SITE.phoneHref} style={{ display: 'inline-flex', gap: 10, alignItems: 'center' }}>
                <IconPhone width={16} height={16} />
                {SITE.phoneDisplay}
              </a>
              <a href={`mailto:${SITE.email}`} style={{ display: 'inline-flex', gap: 10, alignItems: 'center' }}>
                <IconMail width={16} height={16} />
                {SITE.email}
              </a>
              <a href={SITE.mapUrl} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', gap: 10, alignItems: 'flex-start' }}>
                <IconPin width={16} height={16} style={{ marginTop: 4, flex: 'none' }} />
                <span>
                  {s.common.contact.address}
                  <span className="sr-only"> {s.common.newTab}</span>
                </span>
              </a>
            </address>
          </div>
          <div>
            <h2>{s.common.footer.quickLinks}</h2>
            <ul>
              <li><a href={L('/about-us/')}>{s.common.nav.about}</a></li>
              <li><a href={L('/products/')}>{s.common.nav.products}</a></li>
              <li><a href={L('/news/')}>{s.common.nav.news}</a></li>
              <li><a href={L('/contact-us/')}>{s.common.nav.contact}</a></li>
            </ul>
          </div>
          <div>
            <h2>{s.common.footer.technologies}</h2>
            <ul>
              <li><a href={`${L('/products/')}#thermal-cores`}>{s.common.footer.tech.thermal}</a></li>
              <li><a href={`${L('/products/')}#thermal-cores`}>{s.common.footer.tech.multispectral}</a></li>
              <li><a href={L('/product/erg-1045/')}>{s.common.footer.tech.erg1045}</a></li>
              <li><a href={`${L('/')}#featured`}>{s.common.footer.tech.lock}</a></li>
            </ul>
          </div>
          <div>
            <NewsletterForm />
          </div>
        </div>
        <div className="site-footer__bottom">
          <p>{fmt(s.common.footer.rights, { year: BUILD_YEAR })} · {SITE.name}</p>
          <ul>
            <li><a href={L('/terms-and-conditions/')}>{s.common.footer.terms}</a></li>
            <li><a href={L('/privacy-policy/')}>{s.common.footer.privacy}</a></li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
