// Details tab (10.2): the English fields that every language falls back to.
import { useMemo, useState } from 'react';
import { markdownToHtml } from '../../lib/markdown';
import type { Category } from '../types';
import { Field, Notice, SelectField, TextArea, TextField } from '../ui';
import { slugify, type Draft } from './draft';

export const MD_CHEATSHEET = 'Blank line: new paragraph · ## Heading · - Bullet · **bold** · [link text](https://…)';

interface Props {
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  errors: Record<string, string>;
  categories: Category[];
  options: { id: number; name: string; slug: string; status: string }[];
  selfId: number | null;
  published: boolean;
  savedSlug: string | null;
  slugTouched: boolean;
  onSlugTouched: () => void;
}

export function Details({ draft, set, errors, categories, options, selfId, published, savedSlug, slugTouched, onSlugTouched }: Props) {
  const [pick, setPick] = useState(0);
  const preview = useMemo(() => markdownToHtml(draft.description_md), [draft.description_md]);
  const names = useMemo(() => new Map(options.map((o) => [o.id, o])), [options]);
  const available = options.filter((o) => o.id !== selfId && !draft.related.includes(o.id));

  function setName(name: string) {
    set(selfId === null && !slugTouched ? { name, slug: slugify(name) } : { name });
  }

  function setHighlight(i: number, v: string) {
    const h = [...draft.highlights];
    h[i] = v;
    set({ highlights: h });
  }

  function moveRelated(i: number, d: -1 | 1) {
    const r = [...draft.related];
    [r[i], r[i + d]] = [r[i + d], r[i]];
    set({ related: r });
  }

  return (
    <div className="stack">
      <section className="panel stack" aria-labelledby="d-basic">
        <h2 id="d-basic">Basics</h2>
        <div className="form-grid">
          <TextField label="Name" value={draft.name} onChange={setName} required max={190} error={errors.name} className="span-all" />
          <TextField
            label="Address"
            value={draft.slug}
            onChange={(v) => {
              onSlugTouched();
              set({ slug: v.toLowerCase().replace(/[^a-z0-9-]/g, '-') });
            }}
            required
            error={errors.slug}
            hint={`The page lives at /product/${draft.slug || '…'}/. Lowercase letters, numbers and hyphens.`}
          />
          <SelectField
            label="Category"
            value={String(draft.category_id)}
            onChange={(v) => set({ category_id: Number(v) })}
            required
            error={errors.category_id}
            options={[{ value: '0', label: 'Choose a category' }, ...categories.map((c) => ({ value: String(c.id), label: c.name + (c.visible ? '' : ' (hidden)') }))]}
          />
          <TextField label="SKU / model code" value={draft.sku} onChange={(v) => set({ sku: v })} error={errors.sku} hint="Optional. Shown in the specifications." />
        </div>
        {published && savedSlug && draft.slug !== savedSlug ? (
          <Notice kind="warn">
            This product is already published at /product/{savedSlug}/. If you change its address, the old address will forward to the new one, but links on other
            websites will show the old address until they are updated.
          </Notice>
        ) : null}
        <TextArea
          label="Summary"
          value={draft.summary}
          onChange={(v) => set({ summary: v })}
          required
          max={200}
          rows={3}
          error={errors.summary}
          hint="One or two sentences. Shown on product cards, at the top of the page and in search results."
        />
      </section>

      <section className="panel stack" aria-labelledby="d-desc">
        <h2 id="d-desc">Description</h2>
        <div className="grid-2">
          <TextArea label="Description" value={draft.description_md} onChange={(v) => set({ description_md: v })} rows={14} error={errors.description_md} hint={MD_CHEATSHEET} code />
          <div className="field">
            <span className="field__label">Preview</span>
            {/* markdownToHtml escapes everything except its own few tags, so this is safe to insert. */}
            <div className="md-preview" dangerouslySetInnerHTML={{ __html: preview || '<p style="color:#3a4658">Nothing yet.</p>' }} />
          </div>
        </div>
      </section>

      <section className="panel stack" aria-labelledby="d-hl">
        <div className="panel__head" style={{ marginBottom: 0 }}>
          <h2 id="d-hl">Highlights</h2>
          <span className="muted">Up to 6 short lines, shown as bullet points near the top of the page.</span>
        </div>
        {errors.highlights ? <span className="field__error">{errors.highlights}</span> : null}
        {draft.highlights.map((h, i) => (
          <div className="row" key={i} style={{ flexWrap: 'nowrap' }}>
            <div style={{ flex: 1 }}>
              <TextField label={`Highlight ${i + 1}`} value={h} onChange={(v) => setHighlight(i, v)} max={80} />
            </div>
            <button
              type="button"
              className="btn btn--icon btn--ghost"
              aria-label={`Remove highlight ${i + 1}`}
              onClick={() => set({ highlights: draft.highlights.filter((_, j) => j !== i) })}
              style={{ alignSelf: 'end' }}
            >
              ✕
            </button>
          </div>
        ))}
        {draft.highlights.length < 6 ? (
          <div>
            <button type="button" className="btn btn--sm" onClick={() => set({ highlights: [...draft.highlights, ''] })}>
              Add highlight
            </button>
          </div>
        ) : null}
      </section>

      <section className="panel stack" aria-labelledby="d-rel">
        <div className="panel__head" style={{ marginBottom: 0 }}>
          <h2 id="d-rel">Related products</h2>
          <span className="muted">Up to 4, shown at the bottom of the page.</span>
        </div>
        {errors.related ? <span className="field__error">{errors.related}</span> : null}
        {draft.related.length ? (
          <ol className="stack" style={{ margin: 0, paddingLeft: 20 }}>
            {draft.related.map((id, i) => (
              <li key={id}>
                <div className="row">
                  <span style={{ flex: 1 }}>
                    {names.get(id)?.name ?? `Product #${id}`}
                    {names.get(id) && names.get(id)!.status !== 'published' ? <span className="muted"> (draft: hidden until published)</span> : null}
                  </span>
                  <button type="button" className="btn btn--sm btn--icon" aria-label="Move up" disabled={i === 0} onClick={() => moveRelated(i, -1)}>
                    ↑
                  </button>
                  <button type="button" className="btn btn--sm btn--icon" aria-label="Move down" disabled={i === draft.related.length - 1} onClick={() => moveRelated(i, 1)}>
                    ↓
                  </button>
                  <button type="button" className="btn btn--sm btn--ghost" onClick={() => set({ related: draft.related.filter((x) => x !== id) })}>
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="muted">None chosen.</p>
        )}
        {draft.related.length < 4 ? (
          <div className="row">
            <Field label="Add a related product">
              {({ id }) => (
                <select id={id} className="select" value={pick} onChange={(e) => setPick(Number(e.target.value))}>
                  <option value={0}>Choose…</option>
                  {available.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <button
              type="button"
              className="btn"
              style={{ alignSelf: 'end' }}
              disabled={!pick}
              onClick={() => {
                set({ related: [...draft.related, pick] });
                setPick(0);
              }}
            >
              Add
            </button>
          </div>
        ) : null}
      </section>

      <section className="panel stack" aria-labelledby="d-more">
        <h2 id="d-more">Video and field of view</h2>
        <div className="form-grid">
          <TextField
            label="Video address"
            value={draft.video_url}
            onChange={(v) => set({ video_url: v.trim() })}
            error={errors.video_url}
            inputMode="url"
            placeholder="https://www.youtube.com/watch?v=…"
            hint="YouTube or Vimeo only. Visitors start it with a click; nothing loads from YouTube or Vimeo before that."
            className="span-all"
          />
          <TextField label="Horizontal field of view (degrees)" value={draft.fov_h} onChange={(v) => set({ fov_h: v })} inputMode="decimal" error={errors.fov} />
          <TextField
            label="Vertical field of view (degrees)"
            value={draft.fov_v}
            onChange={(v) => set({ fov_v: v })}
            inputMode="decimal"
            hint="Optional. Both angles draw the field-of-view diagram on the page."
          />
        </div>
      </section>
    </div>
  );
}
