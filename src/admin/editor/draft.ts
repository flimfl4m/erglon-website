// The editable English fields of a product, as the editor holds them.
import { makeSlug } from '../../lib/slug';
import type { Product, SpecGroup, SpecTable } from '../types';

export interface Draft {
  name: string;
  slug: string;
  category_id: number;
  sku: string;
  summary: string;
  description_md: string;
  highlights: string[];
  related: number[];
  video_url: string;
  fov_h: string;
  fov_v: string;
  specs: SpecGroup[];
  spec_tables: SpecTable[];
}

export function emptyDraft(categoryId = 0): Draft {
  return {
    name: '',
    slug: '',
    category_id: categoryId,
    sku: '',
    summary: '',
    description_md: '',
    highlights: [],
    related: [],
    video_url: '',
    fov_h: '',
    fov_v: '',
    specs: [],
    spec_tables: [],
  };
}

export function toDraft(p: Product): Draft {
  return {
    name: p.name,
    slug: p.slug,
    category_id: p.category_id,
    sku: p.sku ?? '',
    summary: p.summary,
    description_md: p.description_md ?? '',
    highlights: [...p.highlights],
    related: p.related.map((r) => r.id),
    video_url: p.video_url ?? '',
    fov_h: p.fov_h === null ? '' : String(p.fov_h),
    fov_v: p.fov_v === null ? '' : String(p.fov_v),
    specs: p.specs.map((g) => ({ title: g.title, rows: g.rows.map((r) => ({ ...r })) })),
    spec_tables: p.spec_tables.map((t) => ({ title: t.title, columns: [...t.columns], rows: t.rows.map((r) => [...r]) })),
  };
}

export function toBody(d: Draft): Record<string, unknown> {
  return {
    name: d.name,
    slug: d.slug,
    category_id: d.category_id,
    sku: d.sku,
    summary: d.summary,
    description_md: d.description_md,
    highlights: d.highlights.filter((h) => h.trim() !== ''),
    related: d.related,
    video_url: d.video_url,
    fov_h: d.fov_h.trim(),
    fov_v: d.fov_v.trim(),
    specs: d.specs,
    spec_tables: d.spec_tables,
  };
}

/** The slug made from a product name, at most 80 characters: the same as ProductInput::slugify on the server. */
export function slugify(s: string): string {
  return makeSlug(s, 80);
}

/** Which tab an API field error belongs to. */
export function tabOfError(key: string): 'details' | 'specs' {
  return key.startsWith('specs') || key.startsWith('spec_tables') ? 'specs' : 'details';
}

export function parseTsv(text: string): string[][] {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\n+$/, '')
    .split('\n')
    .map((line) => line.split('\t'));
}
