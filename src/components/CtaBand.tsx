import { useI18n } from '../app/I18n';
import { useShell } from '../app/ShellContext';
import { localize } from '../lib/paths';
import { SITE } from '../content/site';
import { Brackets } from './Brackets';
import { IconArrow, IconPhone } from './Icons';

/** Closing band: one sentence, the support action and the phone number. */
export function CtaBand({ eyebrow, title, text, cta, href }: { eyebrow?: string; title: string; text?: string; cta?: string; href?: string }) {
  const { s, lang } = useI18n();
  const shell = useShell();
  const target = href ?? localize('/contact-us/', lang);
  return (
    <section className="cta-band grid-bg" aria-labelledby="cta-band-title">
      <div className="container cta-band__inner">
        <div>
          {eyebrow && <p className="eyebrow eyebrow--heat">{eyebrow}</p>}
          <h2 id="cta-band-title" className="display-2" data-split="">
            {title}
          </h2>
          {text && <p className="lead" style={{ marginTop: 20 }}>{text}</p>}
        </div>
        <div className="cta-band__actions">
          <a
            className="btn btn--primary lock"
            href={target}
            onClick={(e) => {
              if (!href && shell.openSupport()) e.preventDefault();
            }}
          >
            {cta ?? s.common.nav.cta}
            <IconArrow className="arrow" width={18} height={18} />
            <Brackets />
          </a>
          <a className="btn btn--ghost" href={SITE.phoneHref}>
            <IconPhone width={18} height={18} />
            {SITE.phoneDisplay}
          </a>
        </div>
      </div>
    </section>
  );
}
