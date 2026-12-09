import { createContext, useContext, type ReactNode } from 'react';
import type { Lang } from '../lib/langs';
import type { Strings } from '../i18n';

interface I18nValue {
  lang: Lang;
  s: Strings;
}

const I18nCtx = createContext<I18nValue | null>(null);

export function I18nProvider({ lang, s, children }: I18nValue & { children: ReactNode }) {
  return <I18nCtx.Provider value={{ lang, s }}>{children}</I18nCtx.Provider>;
}

export function useI18n(): I18nValue {
  const v = useContext(I18nCtx);
  if (!v) throw new Error('I18nProvider missing');
  return v;
}
