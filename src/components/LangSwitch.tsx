import { useEffect, useId, useRef, useState } from 'react';
import { LANGS, LANG_META, type Lang } from '../lib/langs';
import { localize } from '../lib/paths';
import { useI18n } from '../app/I18n';
import { useNav } from '../app/App';
import { fmt } from '../i18n';
import { IconGlobe } from './Icons';
import { Flag } from './Flag';

/** Where each language link goes: the same page if it exists in that language, else that language's home. */
export function useLangLinks(): { lang: Lang; href: string; current: boolean }[] {
  const { match } = useNav();
  return LANGS.map((l) => ({
    lang: l,
    href: match.route.langs.includes(l) ? localize(match.rest, l) : localize('/', l),
    current: l === match.lang,
  }));
}

export function rememberLang(l: Lang): void {
  try {
    localStorage.setItem('erglon.lang', l);
  } catch {
    /* private mode */
  }
}

export function LangSwitch() {
  const { s, lang } = useI18n();
  const links = useLangLinks();
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        root.current?.querySelector<HTMLButtonElement>('button')?.focus();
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
  }, [open]);

  return (
    <div className="lang" ref={root}>
      <button
        type="button"
        className="lang__btn"
        aria-expanded={open}
        aria-controls={id}
        // The name starts with what the button shows (its language code), as WCAG 2.5.3 asks.
        aria-label={`${lang.toUpperCase()} — ${fmt(s.common.labelled, { label: s.common.lang.label, value: LANG_META[lang].name })}`}
        onClick={() => setOpen((v) => !v)}
      >
        <IconGlobe />
        <span aria-hidden="true">{lang}</span>
        <span className="lang__label sr-only">{fmt(s.common.lang.current, { language: LANG_META[lang].name })}</span>
      </button>
      <ul id={id} className="lang__list" hidden={!open} aria-label={s.common.lang.choose}>
        {links.map((l) => (
          <li key={l.lang}>
            <a
              href={l.href}
              hrefLang={l.lang}
              lang={l.lang}
              aria-current={l.current ? 'true' : undefined}
              onClick={() => {
                rememberLang(l.lang);
                setOpen(false);
              }}
            >
              <Flag lang={l.lang} />
              <span>{LANG_META[l.lang].name}</span>
              <span className="code" aria-hidden="true">{l.lang}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
