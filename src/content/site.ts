// Business facts used across the site. Change them here only.
export const SITE = {
  name: 'Erglon Group LTD',
  brand: 'ERGLON',
  /** What the logo shows (the wordmark and GROUP under it): links made of the logo say this first (WCAG 2.5.3). */
  logoText: 'ERGLON GROUP',
  phoneDisplay: '+359 (898) 612-354',
  phoneHref: 'tel:+359898612354',
  email: 'info@erglon.com',
  mapUrl: 'https://maps.app.goo.gl/uhh3GrmWakjdVo3z6',
  catalogPdf: '/files/erglon-component-catalog.pdf',
  social: [
    { key: 'facebook', href: 'https://www.facebook.com/ErglonGroupLTD' },
    { key: 'linkedin', href: 'https://www.linkedin.com/company/erglon-ltd/' },
    { key: 'instagram', href: 'https://www.instagram.com/erglon_group/' },
    { key: 'x', href: 'https://x.com/Erglon_LTD' },
    { key: 'google', href: 'https://maps.app.goo.gl/uhh3GrmWakjdVo3z6' },
  ],
} as const;

/** Category slugs in catalogue order (the seed categories; the header panel lists these). */
export const CATEGORY_SLUGS = ['thermal-cores', 'edge-ai-processors', 'microdisplays', 'components'] as const;

/** Build-time year, so the server and the browser always print the same thing. */
export const BUILD_YEAR = Number(import.meta.env.VITE_BUILD_YEAR || new Date().getFullYear());
