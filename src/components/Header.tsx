import { useEffect, useId, useRef, useState } from 'react';
import { SITE } from '../content/site';
import { useI18n } from '../app/I18n';
import { useNav } from '../app/App';
import { localize } from '../lib/paths';
import { CATEGORY_SLUGS } from '../content/site';
import { Logo } from './Logo';
import { LangSwitch } from './LangSwitch';
import { Brackets } from './Brackets';
import { IconChevron } from './Icons';
import { useShell } from '../app/ShellContext';

export function useNavItems() {
  const { s, lang } = useI18n();
  return [
    { id: 'home', href: localize('/', lang), label: s.common.nav.home },
    { id: 'about', href: localize('/about-us/', lang), label: s.common.nav.about },
    { id: 'products', href: localize('/products/', lang), label: s.common.nav.products },
    { id: 'news', href: localize('/news/', lang), label: s.common.nav.news },
    { id: 'contact', href: localize('/contact-us/', lang), label: s.common.nav.contact },
  ] as const;
}

function isCurrent(id: string, routeId: string): boolean {
  if (id === routeId) return true;
  if (id === 'products' && (routeId === 'product' || routeId === 'oled' || routeId === 'processors')) return true;
  if (id === 'news' && routeId === 'post') return true;
  return false;
}

export function Header({ menuOpen, onMenu }: { menuOpen: boolean; onMenu: () => void }) {
  const { s, lang } = useI18n();
  const { match } = useNav();
  const shell = useShell();
  const items = useNavItems();
  const panelId = useId();
  const [panel, setPanel] = useState(false);
  const [solid, setSolid] = useState(false);
  const [hidden, setHidden] = useState(false);
  const header = useRef<HTMLElement>(null);
  const hoverTimer = useRef(0);

  // Solid once scrolled; hide on the way down, return on the way up (never while open or focused).
  useEffect(() => {
    let lastY = window.scrollY;
    let raf = 0;
    const update = () => {
      raf = 0;
      const y = window.scrollY;
      setSolid(y > 24);
      const focusedInside = header.current?.contains(document.activeElement) ?? false;
      if (y < 160 || focusedInside) setHidden(false);
      else if (y > lastY + 6) setHidden(true);
      else if (y < lastY - 6) setHidden(false);
      lastY = y;
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => setPanel(false), [match.path]);

  const effectiveHidden = hidden && !panel && !menuOpen;
  useEffect(() => {
    document.documentElement.dataset.header = effectiveHidden ? 'hidden' : 'shown';
  }, [effectiveHidden]);

  useEffect(() => {
    if (!panel) return;
    const onDoc = (e: Event) => {
      const li = header.current?.querySelector('.site-nav__item--panel');
      if (li && !li.contains(e.target as Node)) setPanel(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPanel(false);
        header.current?.querySelector<HTMLButtonElement>('.site-nav__toggle')?.focus();
      }
    };
    document.addEventListener('pointerdown', onDoc);
    document.addEventListener('focusin', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDoc);
      document.removeEventListener('focusin', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [panel]);

  const finePointer = () => typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  return (
    <header
      ref={header}
      className="site-header"
      data-solid={solid || panel || menuOpen ? 'true' : 'false'}
      data-hidden={effectiveHidden ? 'true' : 'false'}
      onFocus={() => setHidden(false)}
    >
      <div className="site-header__inner container">
        <a className="site-header__logo" href={localize('/', lang)} aria-label={`${SITE.logoText} — ${s.common.nav.home}`}>
          <Logo title={s.common.brand} />
        </a>
        <nav className="site-nav" aria-label={s.common.nav.label}>
          <ul>
            {items.map((it) =>
              it.id === 'products' ? (
                <li
                  key={it.id}
                  className="site-nav__item site-nav__item--panel"
                  onPointerEnter={() => {
                    if (!finePointer()) return;
                    window.clearTimeout(hoverTimer.current);
                    hoverTimer.current = window.setTimeout(() => setPanel(true), 120);
                  }}
                  onPointerLeave={() => {
                    if (!finePointer()) return;
                    window.clearTimeout(hoverTimer.current);
                    hoverTimer.current = window.setTimeout(() => setPanel(false), 220);
                  }}
                >
                  <a className="site-nav__link" href={it.href} aria-current={isCurrent(it.id, match.route.id) ? 'page' : undefined}>
                    {it.label}
                  </a>
                  <button
                    type="button"
                    className="site-nav__toggle"
                    aria-expanded={panel}
                    aria-controls={panelId}
                    aria-label={s.common.nav.productsPanel}
                    onClick={() => setPanel((v) => !v)}
                  >
                    <IconChevron />
                  </button>
                  <div id={panelId} className="site-nav__panel" hidden={!panel}>
                    <ul>
                      {CATEGORY_SLUGS.map((slug, i) => (
                        <li key={slug}>
                          <a href={`${localize('/products/', lang)}#${slug}`}>
                            <span className="idx">0{i + 1}</span>
                            <span>{s.common.categories[slug]}</span>
                          </a>
                        </li>
                      ))}
                      <li>
                        <a className="all" href={localize('/products/', lang)}>
                          <span className="idx">→</span>
                          <span>{s.common.nav.allProducts}</span>
                        </a>
                      </li>
                    </ul>
                  </div>
                </li>
              ) : (
                <li key={it.id} className="site-nav__item">
                  <a className="site-nav__link" href={it.href} aria-current={isCurrent(it.id, match.route.id) ? 'page' : undefined}>
                    {it.label}
                  </a>
                </li>
              ),
            )}
          </ul>
        </nav>
        <div className="site-header__end">
          <LangSwitch />
          <a
            className="btn btn--primary btn--sm header-cta lock"
            href={localize('/contact-us/', lang)}
            onClick={(e) => {
              if (shell.openSupport()) e.preventDefault();
            }}
          >
            {s.common.nav.cta}
            <Brackets />
          </a>
          <button type="button" className="menu-btn" aria-expanded={menuOpen} aria-controls="mobile-menu" onClick={onMenu}>
            <span className="menu-btn__bars" aria-hidden="true">
              <i />
              <i />
            </span>
            <span className="menu-btn__label">{s.common.nav.menu}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
