// Types for news-check.mjs, the rules of scripts/check-news.mjs, as tests/unit/check-news.test.ts uses them.

export type Lang = 'en' | 'fr' | 'de' | 'uk' | 'it' | 'es' | 'bg';
export type FactKind = 'FIG' | 'CODE' | 'DATE' | 'AMOUNT' | 'EMAIL' | 'URL';
export type Facts = Record<FactKind, Set<string>>;

export interface NewsPicture {
  id: number;
  src: string;
  width: number;
  height: number;
}

export interface NewsAttachment {
  id: number;
  label: string;
  href: string;
  bytes: number;
}

/** content/news/<slug>.json. Any key is allowed: the rules check what a file really holds. */
export interface NewsOriginal {
  id: number;
  slug: string;
  title: string;
  date: string;
  publishedAt: string;
  wpId: number;
  lang: string;
  official: boolean;
  image: string | null;
  imageAlt?: string;
  imageW?: number;
  imageH?: number;
  cover: number | null;
  pictures: NewsPicture[];
  excerpt: string;
  description?: string;
  body: string;
  bodyHtml: string;
  attachments: NewsAttachment[];
  [key: string]: unknown;
}

export interface SourceHash {
  title?: string;
  excerpt?: string;
  description?: string;
  coverAlt?: string;
  body?: string;
  attachments?: Record<string, string>;
  [key: string]: unknown;
}

/** content/news/<slug>.<lang>.json. Every key is optional: rule T3 says which must be there. */
export interface NewsTranslation {
  title?: string;
  excerpt?: string;
  description?: string;
  coverAlt?: string;
  body?: string;
  attachments?: Record<string, string>;
  origin?: string;
  sourceHash?: SourceHash;
  translatedAt?: string;
  [key: string]: unknown;
}

/** A file as read: its name, its text, and the parsed object (null, with error set, when it is not a JSON object). */
export interface FileEntry<T> {
  file: string;
  text: string;
  data: T | null;
  error?: string | null;
}

/** For the file rules: '/files/news/<slug>/<name>' → size in bytes, as found under public/files/news. */
export interface FilesContext {
  files?: Map<string, number>;
}

export interface FixedRow {
  original: string;
  /** The rendering per language; null where the cell holds "–" or nothing (no rule). */
  cells: Record<Lang, string | null>;
}

export interface Glossary {
  kept: string[];
  fixed: FixedRow[];
}

export interface Block {
  tag: 'p' | 'h2' | 'h3' | 'ul' | 'ol' | 'pre' | 'figure';
  model: unknown[];
  text: string;
  units: string[];
  links: { href: string; text: string }[];
}

export type Args =
  | { mode: 'check' | 'stamp' | 'restamp'; partial: boolean; lang: Lang | null; names: string[]; help: boolean; error?: undefined }
  | { error: string };

export const FIG: RegExp;
export const CODE: RegExp;
export const DATE: RegExp;
export const AMOUNT: RegExp;
export const EMAIL: RegExp;
export const URL: RegExp;
export const FACT_KINDS: readonly FactKind[];
export const ORIGINAL_LIMITS: Readonly<Record<'title' | 'excerpt' | 'description' | 'imageAlt' | 'label' | 'body', number>>;
export const RATIO: Readonly<Record<string, Readonly<Record<string, readonly [number, number]>>>>;
export const RATIO_OTHER: readonly [number, number];
export const FIELD_RATIO: readonly [number, number];
export const TRANSLATION_LIMITS: Readonly<Record<'title' | 'excerpt' | 'description' | 'coverAlt' | 'label' | 'body', number>>;

export function foldCodes(s: string): string;
export function facts(text: string): Facts;
export function hasTerm(text: string, term: string): boolean;
export function termsOnly(value: string, kept?: readonly string[]): boolean;
export function withoutFences(md: string): string;
export function bodyBlocks(md: string, pictures: readonly NewsPicture[]): readonly Block[];
export function bodyText(md: string, pictures: readonly NewsPicture[], opts?: { fences?: boolean }): string;

export function o1(entry: FileEntry<NewsOriginal>): string[];
export function o2(entry: FileEntry<NewsOriginal>): string[];
export function o3(posts: readonly NewsOriginal[]): string[];
export function o4(o: NewsOriginal): string[];
export function o5(o: NewsOriginal): string[];
export function o6(o: NewsOriginal, ctx?: FilesContext): string[];
export function o6Ids(posts: readonly NewsOriginal[]): string[];
export function o7(o: NewsOriginal): string[];
export function o8(o: NewsOriginal): string[];
export function o9(o: NewsOriginal): string[];
export function o10(o: NewsOriginal, ctx?: FilesContext): string[];
export function o10Ids(posts: readonly NewsOriginal[]): string[];
export function o11(posts: readonly NewsOriginal[], ctx?: FilesContext): string[];
export function o12(o: NewsOriginal): string[];
export function checkOriginal(entry: FileEntry<NewsOriginal>, ctx?: FilesContext): string[];
export function checkOriginalSet(entries: readonly FileEntry<NewsOriginal>[], ctx?: FilesContext): string[];

export function t1(file: string, originals: ReadonlyMap<string, NewsOriginal>): string[];
export function t1Missing(posts: readonly NewsOriginal[], have: ReadonlySet<string>, langs?: readonly string[]): string[];
export function t2(entry: FileEntry<NewsTranslation>): string[];
export function t3(t: NewsTranslation, o: NewsOriginal, opts?: { stamping?: boolean }): string[];
export function t4(t: NewsTranslation): string[];
export function t5(t: NewsTranslation): string[];
export function t6(t: NewsTranslation, o: NewsOriginal, lang: string): string[];
export function t7(t: NewsTranslation, o: NewsOriginal): string[];
export function t8(t: NewsTranslation, o: NewsOriginal): string[];
export function t9(t: NewsTranslation, o: NewsOriginal): string[];
export function t10(t: NewsTranslation, o: NewsOriginal, glossary?: Pick<Glossary, 'kept'>): string[];
export function t11(t: NewsTranslation, o: NewsOriginal, lang: string, glossary?: Pick<Glossary, 'fixed'>): string[];
export function t12(t: NewsTranslation, lang: string): string[];
export function t13(t: NewsTranslation, o: NewsOriginal, glossary?: Pick<Glossary, 'kept'>): string[];
export function t14(t: NewsTranslation): string[];
export function t15(t: NewsTranslation, o: NewsOriginal, lang: string): string[];
export function t16(t: NewsTranslation): string[];
export function checkTranslation(entry: FileEntry<NewsTranslation>, originals: ReadonlyMap<string, NewsOriginal>, glossary?: Glossary | null): string[];

export function stampProblems(entry: FileEntry<NewsTranslation>, originals: ReadonlyMap<string, NewsOriginal>): string[];
export function stamp(t: NewsTranslation, o: NewsOriginal, opts?: { restamp?: boolean }): NewsTranslation;
export function parseGlossary(text: string): Glossary & { problems: string[] };
export function parseArgs(argv: readonly string[]): Args;

// Re-exported from news.mjs.
export function canonicalOriginal(o: NewsOriginal): NewsOriginal;
export function canonicalTranslation(t: NewsTranslation): NewsTranslation;
export function expectedHashes(original: NewsOriginal, translation?: NewsTranslation | null): SourceHash;
export function jsonText(obj: unknown): string;
export function pictureMap(pictures: readonly NewsPicture[]): Record<string, { path_base: string; ext: string; widths: number[]; width: number; height: number }>;
