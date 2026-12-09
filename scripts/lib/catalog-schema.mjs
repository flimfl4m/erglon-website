// The seed catalogue's file format (content/catalog/). Shared by validate-catalog.mjs and gen-seed.mjs.
import { z } from 'zod';

export const LANGS = ['en', 'fr', 'de', 'uk', 'it', 'es', 'bg'];
export const OTHER_LANGS = LANGS.slice(1);
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,80}$/;

const text = (max) => z.string().max(max);
const nonEmpty = (max) => z.string().trim().min(1).max(max);

/** Markdown-lite: paragraphs, "## " headings, "- " bullets, **bold**, [text](url). Nothing else. */
export function markdownLiteProblems(md) {
  const out = [];
  if (md == null) return out;
  if (/<\/?[a-z][^>]*>/i.test(md)) out.push('raw HTML tag');
  for (const line of md.split('\n')) {
    if (/^#{1}\s|^#{3,}\s/.test(line)) out.push(`only "## " headings are allowed: ${line.slice(0, 60)}`);
    if (/^\s*[*+]\s/.test(line)) out.push(`bullets must start with "- ": ${line.slice(0, 60)}`);
    if (/^\s*\d+\.\s/.test(line)) out.push(`numbered lists are not supported: ${line.slice(0, 60)}`);
    if (/^\s*\|/.test(line)) out.push(`tables belong in "tables": ${line.slice(0, 60)}`);
  }
  for (const m of md.matchAll(/\[([^\]]*)\]\(([^)]*)\)/g)) {
    if (!/^(https:\/\/|mailto:|tel:|\/)/.test(m[2])) out.push(`link must be https:, mailto:, tel: or site-relative: ${m[2]}`);
  }
  return out;
}

const md = (max) => z.string().max(max).superRefine((v, ctx) => {
  for (const p of markdownLiteProblems(v)) ctx.addIssue({ code: 'custom', message: p });
});

export const specGroup = z.object({
  title: nonEmpty(120),
  rows: z.array(z.object({ label: nonEmpty(160), value: nonEmpty(600) }).strict()).min(1).max(60),
}).strict();

export const specTable = z.object({
  title: nonEmpty(160),
  columns: z.array(text(160)).min(2).max(12),
  rows: z.array(z.array(text(300)).min(2).max(12)).min(1).max(80),
}).strict().superRefine((t, ctx) => {
  t.rows.forEach((r, i) => {
    if (r.length !== t.columns.length) ctx.addIssue({ code: 'custom', message: `table "${t.title}" row ${i} has ${r.length} cells, expected ${t.columns.length}` });
  });
});

export const productSchema = z.object({
  slug: z.string().regex(SLUG_RE),
  category: z.string().regex(SLUG_RE),
  sort: z.number().int().min(0).max(10000),
  status: z.enum(['published', 'draft']).default('published'),
  name: nonEmpty(190),
  sku: z.string().trim().min(1).max(100).nullable(),
  summary: text(200),
  description_md: md(20000).nullable(),
  highlights: z.array(nonEmpty(80)).max(6),
  specs: z.array(specGroup).max(12),
  tables: z.array(specTable).max(8),
  video_url: z.string().regex(/^https:\/\/(www\.)?(youtube\.com|youtu\.be|vimeo\.com|player\.vimeo\.com)\//).nullable(),
  fov: z.object({ h: z.number().positive().max(360), v: z.number().positive().max(360) }).strict().nullable(),
  images: z.array(z.object({ src: nonEmpty(300), alt: nonEmpty(300) }).strict()).max(20),
  documents: z.array(z.object({
    title: nonEmpty(190),
    kind: z.enum(['datasheet', 'manual', 'software', 'catalog', 'other']),
    access: z.enum(['public', 'request']),
    file: z.string().regex(/^\/files\/[a-z0-9][a-z0-9._-]*\.pdf$/).nullable(),
  }).strict().superRefine((d, ctx) => {
    if (d.access === 'public' && !d.file) ctx.addIssue({ code: 'custom', message: 'a public document needs a file' });
    if (d.access === 'request' && d.file) ctx.addIssue({ code: 'custom', message: 'an on-request document has no file' });
  })).max(12),
  related: z.array(z.string().regex(SLUG_RE)).max(4),
}).strict();

/** One translation file: the same fields, every one optional; specs and tables keep the English structure. */
export const productTranslationSchema = z.object({
  name: nonEmpty(190).optional(),
  summary: text(260).optional(),
  description_md: md(24000).nullable().optional(),
  highlights: z.array(nonEmpty(100)).max(6).optional(),
  specs: z.array(specGroup).max(12).optional(),
  tables: z.array(specTable).max(8).optional(),
  image_alts: z.array(nonEmpty(300)).max(20).optional(),
  document_titles: z.array(nonEmpty(190)).max(12).optional(),
}).strict();

export const categorySchema = z.object({
  slug: z.string().regex(SLUG_RE),
  name: nonEmpty(190),
  intro_md: md(6000).nullable(),
  more_md: md(8000).nullable(),
  note_path: z.string().regex(/^\/[a-z0-9-]+\/$/).nullable(),
  sort: z.number().int().min(0),
}).strict();

export const categoryTranslationSchema = z.record(z.string().regex(SLUG_RE), z.object({
  name: nonEmpty(190).optional(),
  intro_md: md(8000).nullable().optional(),
  more_md: md(10000).nullable().optional(),
}).strict());

/** Same structure check: a translation's specs/tables must mirror the English ones cell for cell. */
export function structureProblems(en, tr) {
  const out = [];
  if (tr.highlights && tr.highlights.length !== en.highlights.length) out.push(`highlights: ${tr.highlights.length} vs ${en.highlights.length}`);
  if (tr.specs) {
    if (tr.specs.length !== en.specs.length) out.push(`specs groups: ${tr.specs.length} vs ${en.specs.length}`);
    else tr.specs.forEach((g, i) => { if (g.rows.length !== en.specs[i].rows.length) out.push(`specs[${i}] rows: ${g.rows.length} vs ${en.specs[i].rows.length}`); });
  }
  if (tr.tables) {
    if (tr.tables.length !== en.tables.length) out.push(`tables: ${tr.tables.length} vs ${en.tables.length}`);
    else tr.tables.forEach((t, i) => {
      const e = en.tables[i];
      if (t.columns.length !== e.columns.length || t.rows.length !== e.rows.length) out.push(`tables[${i}] shape differs`);
    });
  }
  if (tr.image_alts && tr.image_alts.length !== en.images.length) out.push(`image_alts: ${tr.image_alts.length} vs ${en.images.length}`);
  if (tr.document_titles && tr.document_titles.length !== en.documents.length) out.push(`document_titles: ${tr.document_titles.length} vs ${en.documents.length}`);
  return out;
}
