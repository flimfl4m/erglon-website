import { useEffect, useState } from 'react';
import { useNav } from '../app/App';
import { LANGS, type Lang } from '../lib/langs';
import { localize } from '../lib/paths';
import { rememberLang } from './LangSwitch';

// Written in the suggested language itself, so these few lines live here rather than in the string files.
const TEXT: Record<Lang, { line: string; go: string; no: string }> = {
  en: { line: 'This page is also available in English.', go: 'View in English', no: 'No, thanks' },
  fr: { line: 'Cette page est également disponible en français.', go: 'Afficher en français', no: 'Non, merci' },
  de: { line: 'Diese Seite ist auch auf Deutsch verfügbar.', go: 'Auf Deutsch anzeigen', no: 'Nein, danke' },
  uk: { line: 'Ця сторінка доступна також українською мовою.', go: 'Відкрити українською', no: 'Ні, дякую' },
  it: { line: 'Questa pagina è disponibile anche in italiano.', go: 'Visualizza in italiano', no: 'No, grazie' },
  es: { line: 'Esta página también está disponible en español.', go: 'Ver en español', no: 'No, gracias' },
  bg: { line: 'Тази страница е достъпна и на български език.', go: 'Към българската версия', no: 'Не, благодаря' },
};

/**
 * First visit, no stored choice, browser prefers another of our languages: offer it once (never redirect). Only a
 * language this page has its own version in: a post's page in another language may show the original.
 */
export function SuggestBar() {
  const { match, langs } = useNav();
  const [target, setTarget] = useState<Lang | null>(null);
  useEffect(() => {
    try {
      if (localStorage.getItem('erglon.lang') || sessionStorage.getItem('erglon.suggested')) return;
    } catch {
      return;
    }
    const prefs = (navigator.languages?.length ? navigator.languages : [navigator.language]).map((l) => l.slice(0, 2).toLowerCase());
    const first = prefs.find((p) => (LANGS as readonly string[]).includes(p)) as Lang | undefined;
    if (first && first !== match.lang && langs.includes(first)) setTarget(first);
    // Only on the first page of the visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The offer stays while the visit goes on, but only on pages that have that language's own version.
  if (!target || !langs.includes(target)) return null;
  const t = TEXT[target];
  const dismiss = () => {
    try {
      sessionStorage.setItem('erglon.suggested', '1');
      localStorage.setItem('erglon.lang', match.lang);
    } catch {
      /* ignore */
    }
    setTarget(null);
  };
  return (
    <div className="suggest" role="region" aria-label={t.line} lang={target}>
      <p>{t.line}</p>
      <div className="suggest__actions">
        <a className="btn btn--primary btn--sm" href={localize(match.rest, target)} hrefLang={target} onClick={() => { rememberLang(target); setTarget(null); }}>
          {t.go}
        </a>
        <button type="button" className="btn btn--ghost btn--sm" onClick={dismiss}>
          {t.no}
        </button>
      </div>
    </div>
  );
}
