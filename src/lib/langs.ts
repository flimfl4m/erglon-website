export const LANGS = ['en', 'fr', 'de', 'uk', 'it', 'es', 'bg'] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = 'en';

export const LANG_META: Record<Lang, { name: string; ogLocale: string; cyrillic: boolean; intl: string }> = {
  en: { name: 'English', ogLocale: 'en_US', cyrillic: false, intl: 'en-US' },
  fr: { name: 'Français', ogLocale: 'fr_FR', cyrillic: false, intl: 'fr-FR' },
  de: { name: 'Deutsch', ogLocale: 'de_DE', cyrillic: false, intl: 'de-DE' },
  uk: { name: 'Українська', ogLocale: 'uk_UA', cyrillic: true, intl: 'uk-UA' },
  it: { name: 'Italiano', ogLocale: 'it_IT', cyrillic: false, intl: 'it-IT' },
  es: { name: 'Español', ogLocale: 'es_ES', cyrillic: false, intl: 'es-ES' },
  bg: { name: 'Български', ogLocale: 'bg_BG', cyrillic: true, intl: 'bg-BG' },
};

export function isLang(v: unknown): v is Lang {
  return typeof v === 'string' && (LANGS as readonly string[]).includes(v);
}
