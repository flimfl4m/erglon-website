import { useEffect, useRef } from 'react';
import { useI18n } from '../app/I18n';
import { useNav } from '../app/App';
import { localize } from '../lib/paths';
import { LANG_META } from '../lib/langs';
import { CATEGORY_SLUGS, SITE } from '../content/site';
import { Logo } from './Logo';
import { IconClose } from './Icons';
import { Flag } from './Flag';
import { useNavItems } from './Header';
import { rememberLang, useLangLinks } from './LangSwitch';

export function MobileMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { s, lang } = useI18n();
  const { match } = useNav();
  const items = useNavItems();
  const langs = useLangLinks();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const html = document.documentElement;
    html.style.overflow = 'hidden';
    void import('../motion/scroll').then(({ getLenis }) => getLenis()?.stop());
    const first = root.current?.querySelector<HTMLElement>('a, button');
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !root.current) return;
      const f = [...root.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')];
      if (!f.length) return;
      const a = f[0];
      const z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) {
        e.preventDefault();
        z.focus();
      } else if (!e.shiftKey && document.activeElement === z) {
        e.preventDefault();
        a.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      html.style.overflow = '';
      void import('../motion/scroll').then(({ getLenis }) => getLenis()?.start());
      document.removeEventListener('keydown', onKey);
      document.querySelector<HTMLButtonElement>('.menu-btn')?.focus({ preventScroll: true });
    };
  }, [open, onClose]);

  return (
    <div id="mobile-menu" ref={root} className="mmenu" role="dialog" aria-modal="true" aria-label={s.common.nav.menu} hidden={!open}>
      <div className="container">
        <div className="mmenu__top">
          <a href={localize('/', lang)} aria-label={`${SITE.logoText} — ${s.common.nav.home}`} className="site-header__logo">
            <Logo title={s.common.brand} />
          </a>
          <button type="button" className="menu-btn" style={{ display: 'inline-flex' }} onClick={onClose} aria-label={s.common.nav.closeMenu}>
            <IconClose width={18} height={18} />
            <span aria-hidden="true">{s.common.actions.close}</span>
          </button>
        </div>
        <nav className="mmenu__nav" aria-label={s.common.nav.label}>
          <ul>
            {items.map((it, i) => (
              <li key={it.id}>
                <a className="mmenu__main" href={it.href} aria-current={match.route.id === it.id ? 'page' : undefined}>
                  <span className="idx" aria-hidden="true">
                    0{i + 1}
                  </span>
                  {it.label}
                </a>
                {it.id === 'products' && (
                  <ul className="mmenu__sub">
                    {CATEGORY_SLUGS.map((slug) => (
                      <li key={slug}>
                        <a href={`${localize('/products/', lang)}#${slug}`}>{s.common.categories[slug]}</a>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </nav>
        <p className="eyebrow" style={{ marginBottom: 14 }}>
          {s.common.lang.label}
        </p>
        <ul className="mmenu__langs">
          {langs.map((l) => (
            <li key={l.lang}>
              <a href={l.href} hrefLang={l.lang} lang={l.lang} aria-current={l.current ? 'true' : undefined} onClick={() => rememberLang(l.lang)}>
                <Flag lang={l.lang} />
                {LANG_META[l.lang].name}
              </a>
            </li>
          ))}
        </ul>
        <div className="mmenu__contact">
          <a href={SITE.phoneHref}>{SITE.phoneDisplay}</a>
          <a href={`mailto:${SITE.email}`}>{SITE.email}</a>
          <span>{s.common.contact.address}</span>
        </div>
      </div>
    </div>
  );
}
