// Shapes the admin API returns.

export interface Category {
  id: number;
  slug: string;
  name: string;
  intro_md: string | null;
  more_md: string | null;
  note_path: string | null;
  visible: boolean;
  counts: { published: number; draft: number; trash: number };
  translations: Record<string, string>;
}

export interface ProductRow {
  id: number;
  slug: string;
  name: string;
  sku: string | null;
  status: 'published' | 'draft';
  trashed: boolean;
  deleted_at: string | null;
  category: { id: number; name: string };
  sort_order: number;
  updated_at: string;
  thumb: string | null;
  translations: Record<string, string>;
  pinned: boolean;
}

export interface SpecGroup {
  title: string;
  rows: { label: string; value: string }[];
}

export interface SpecTable {
  title: string;
  columns: string[];
  rows: string[][];
}

export interface ProductImage {
  id: number;
  src: string;
  large: string;
  width: number;
  height: number;
  alt: string;
  alt_i18n: Record<string, string>;
  is_primary: boolean;
  origin: string;
}

export interface ProductDoc {
  id: number;
  title: string;
  title_i18n: Record<string, string>;
  kind: 'datasheet' | 'manual' | 'software' | 'catalog' | 'other';
  access: 'public' | 'request';
  file_path: string | null;
  file_bytes: number | null;
  origin: string;
}

export interface Product {
  id: number;
  slug: string;
  status: 'published' | 'draft';
  trashed: boolean;
  revision: number;
  published_at: string | null;
  updated_at: string;
  created_at: string;
  category_id: number;
  name: string;
  sku: string | null;
  summary: string;
  description_md: string | null;
  highlights: string[];
  specs: SpecGroup[];
  spec_tables: SpecTable[];
  video_url: string | null;
  fov_h: number | null;
  fov_v: number | null;
  related: { id: number; name: string; slug: string; public: boolean }[];
  images: ProductImage[];
  documents: ProductDoc[];
  pinned: boolean;
  url: string;
}

export interface PublishResult {
  ok: boolean;
  error?: string;
}

// ---------- news ----------

/** One language of a post: its original ('source'), or a translation that is complete, outdated, partial or missing. */
export type TrSummary = 'source' | 'complete' | 'outdated' | 'partial' | 'none';

/** A picture of a post (cover or in the text). widths [] means one file at path_base.ext (pictures from the old website). */
export interface NewsImage {
  id: number;
  path_base: string;
  ext: string;
  widths: number[];
  width: number;
  height: number;
  src: string;
  srcset: string;
  large: string;
  origin: 'seed' | 'upload';
  /** The languages whose text shows this picture (image:<id>), original first. */
  used_in: string[];
}

export interface NewsAttachment {
  id: number;
  /** In the post's original language. */
  label: string;
  label_i18n: Record<string, string>;
  file_path: string;
  ext: 'pdf' | 'doc' | 'docx';
  file_bytes: number | null;
  origin: 'seed' | 'upload';
  /** The original text links to this file already. */
  linked: boolean;
}

export interface NewsPost {
  id: number;
  slug: string;
  status: 'published' | 'draft';
  trashed: boolean;
  revision: number;
  published_at: string | null;
  updated_at: string;
  created_at: string;
  source_lang: string;
  official: boolean;
  post_date: string;
  title: string;
  excerpt: string;
  description: string;
  body_md: string;
  cover_image_id: number | null;
  cover_alt: string;
  images: NewsImage[];
  attachments: NewsAttachment[];
  translations: Record<string, TrSummary>;
  /** Languages with their own version (the original first): the ones the website shows in their own language. */
  own: string[];
  urls: Record<string, string>;
  url: string;
  old_slugs: string[];
  /** The address is now used by a page of the site: it must change before the post can be published. */
  slug_reserved: boolean;
}

export interface NewsRow {
  id: number;
  slug: string;
  title: string;
  source_lang: string;
  status: 'published' | 'draft';
  trashed: boolean;
  deleted_at: string | null;
  official: boolean;
  post_date: string;
  published_at: string | null;
  updated_at: string;
  thumb: string | null;
  translations: Record<string, TrSummary>;
  own: string[];
  url: string;
}

/** The post page as the website shows it in one language (PostData from the server); the four blocks are HTML it rendered. */
export interface PostPreviewPage {
  kind: 'post';
  slug: string;
  lang: string;
  textLang: string;
  sourceLang: string;
  langs: string[];
  translated: boolean;
  machine: boolean;
  official: boolean;
  title: string;
  description: string;
  date: string;
  dateText: string;
  image: { src: string; og: string; w: number; h: number; alt: string } | null;
  revision: number;
  noteHtml: string;
  coverHtml: string;
  bodyHtml: string;
  filesHtml: string;
}
