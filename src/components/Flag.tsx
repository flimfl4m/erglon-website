import type { ReactNode } from 'react';
import type { Lang } from '../lib/langs';

// Drawn as SVG, not emoji: Windows shows flag emoji as two letters. Every flag sits in the same 3:2 box. English
// uses the United Kingdom's flag, the usual mark for English on European sites.
const FLAGS: Record<Lang, ReactNode> = {
  en: (
    <>
      <rect width="30" height="20" fill="#012169" />
      <path d="M0 0L30 20M30 0L0 20" stroke="#fff" strokeWidth="4" />
      <path d="M0 0L30 20M30 0L0 20" stroke="#c8102e" strokeWidth="1.6" />
      <path d="M15 0V20M0 10H30" stroke="#fff" strokeWidth="6" />
      <path d="M15 0V20M0 10H30" stroke="#c8102e" strokeWidth="3.6" />
    </>
  ),
  fr: (
    <>
      <rect width="10" height="20" fill="#0055a4" />
      <rect x="10" width="10" height="20" fill="#fff" />
      <rect x="20" width="10" height="20" fill="#ef4135" />
    </>
  ),
  de: (
    <>
      <rect width="30" height="20" fill="#dd0000" />
      <rect width="30" height="6.67" fill="#000" />
      <rect y="13.33" width="30" height="6.67" fill="#ffce00" />
    </>
  ),
  uk: (
    <>
      <rect width="30" height="10" fill="#0057b7" />
      <rect y="10" width="30" height="10" fill="#ffd700" />
    </>
  ),
  it: (
    <>
      <rect width="10" height="20" fill="#009246" />
      <rect x="10" width="10" height="20" fill="#fff" />
      <rect x="20" width="10" height="20" fill="#ce2b37" />
    </>
  ),
  es: (
    <>
      <rect width="30" height="20" fill="#aa151b" />
      <rect y="5" width="30" height="10" fill="#f1bf00" />
    </>
  ),
  bg: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <rect y="6.67" width="30" height="6.67" fill="#00966e" />
      <rect y="13.33" width="30" height="6.67" fill="#d62612" />
    </>
  ),
};

/** A small flag beside a language's name. Decorative: the name next to it says which language it is. */
export function Flag({ lang }: { lang: Lang }) {
  return (
    <svg className="flag" viewBox="0 0 30 20" width="21" height="14" aria-hidden="true" focusable="false">
      {FLAGS[lang]}
    </svg>
  );
}
