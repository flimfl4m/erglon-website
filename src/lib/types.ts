import type { ComponentType } from 'react';
import type { Lang } from './langs';
import type { Strings } from '../i18n';

export interface HeadLink {
  hreflang: string;
  href: string;
}

export interface HeadData {
  title: string;
  description?: string;
  /** Path on the production site (no origin). */
  canonical?: string;
  alternates?: HeadLink[];
  ogImage?: string;
  ogType?: string;
  jsonLd?: object[];
  noindex?: boolean;
  /** Template pages: PHP fills <!--slot:head--> instead. */
  slot?: boolean;
}

export interface Img {
  src: string;
  srcset?: string;
  alt: string;
  w: number;
  h: number;
}

export interface ProductData {
  kind: 'product';
  slug: string;
  lang: Lang;
  name: string;
  summary: string;
  sku: string | null;
  category: { slug: string; name: string };
  highlights: string[];
  image: Img | null;
  /** First public document, offered as a secondary hero action. */
  datasheet?: { href: string; title: string } | null;
  detailsHtml: string;
  revision?: number;
  template?: boolean;
}

export interface CatalogData {
  kind: 'catalog';
  lang: Lang;
  revision?: number;
  html: string;
  categories: { slug: string; name: string; count: number; notePath?: string | null; cardsHtml: string }[];
  template?: boolean;
}

/** A post's cover. */
export interface PostImage {
  /** Site path of the cover's main file. */
  src: string;
  /** Site path of the social card (og:image). */
  og: string;
  w: number;
  h: number;
  alt: string;
}

/**
 * A news post in one page language.
 * PHP renders the four HTML blocks. React never formats a post date or a byte size itself.
 */
export interface PostData {
  kind: 'post';
  slug: string;
  /** The page's language (the address's). */
  lang: Lang;
  /** Language of the title and body shown: lang when it has its own version, else sourceLang. */
  textLang: Lang;
  sourceLang: Lang;
  /** Languages with their own version, in LANGS order. Always includes sourceLang. */
  langs: Lang[];
  /** textLang !== sourceLang */
  translated: boolean;
  /** The text shown is an unconfirmed machine translation. */
  machine: boolean;
  /** Flagged official (the EU project notices): a translation of it is labelled unofficial. */
  official: boolean;
  title: string;
  /** The meta description: the description, else the excerpt. */
  description: string;
  /** Original publication date, YYYY-MM-DD. */
  date: string;
  /** The date as PHP writes it in lang (the build's format block). */
  dateText: string;
  image: PostImage | null;
  revision: number;
  /** PHP-rendered HTML. On a published page these are read back from the DOM and are not in #page-data. */
  noteHtml: string;
  coverHtml: string;
  bodyHtml: string;
  filesHtml: string;
  /** Build-time template data only; PHP never sends it. */
  template?: boolean;
}

/** The news list in one language. */
export interface NewsData {
  kind: 'news';
  lang: Lang;
  revision: number;
  count: number;
  /** PHP-rendered list (read back from [data-news] on a published page). */
  html: string;
  /** Build-time template data only; PHP never sends it. */
  template?: boolean;
}

export interface Params {
  [key: string]: string;
}

export interface PageProps<D = unknown> {
  lang: Lang;
  path: string;
  rest: string;
  params: Params;
  data: D;
}

export interface HeadCtx<D = unknown> {
  lang: Lang;
  path: string;
  rest: string;
  params: Params;
  data: D;
  s: Strings;
}

export interface PageModule<D = unknown> {
  default: ComponentType<PageProps<D>>;
  head: (ctx: HeadCtx<D>) => HeadData;
  /** The languages this page has its own version in, when that isn't every language of its route (posts). */
  langs?: (data: D) => readonly Lang[];
}
