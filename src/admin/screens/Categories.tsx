// Categories (10.1 #6): add, rename, reorder, hide; introduction text; translations.
// A category with products can't be deleted; its address (slug) is fixed once created.
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { get, post } from '../api';
import { errorText, fieldErrors } from '../messages';
import { useLeaveWarning } from '../router';
import type { Category } from '../types';
import { Badge, Check, confirmDialog, ErrorNotice, Loading, Notice, PageHead, publishNote, TextArea, TextField, toast, TranslationDots, useLoad } from '../ui';
import { MD_CHEATSHEET } from '../editor/Details';
import { TranslationsPanel } from '../editor/Translations';

export function Categories() {
  const { data, error, loading, reload, setData } = useLoad(() => get<{ items: Category[] }>('categories'), []);
  const [open, setOpen] = useState<number | 'new' | null>(null);
  const [mode, setMode] = useState<'edit' | 'translations'>('edit');
  // A new order that isn't saved yet, as category ids. It outlasts a reload (after a category is saved or deleted).
  const [order, setOrder] = useState<number[] | null>(null);
  // Unsaved input in the open form or translations panel, which opening another one would lose.
  const [formDirty, setFormDirty] = useState(false);
  const [trDirty, setTrDirty] = useState(false);
  const orderDirty = order !== null;
  useLeaveWarning(orderDirty || trDirty);

  const items = useMemo(() => {
    const fresh = data?.items ?? [];
    if (!order) return fresh;
    const byId = new Map(fresh.map((c) => [c.id, c]));
    return [...order.flatMap((id) => byId.get(id) ?? []), ...fresh.filter((c) => !order.includes(c.id))];
  }, [data, order]);

  function move(i: number, d: -1 | 1) {
    const next = items.map((c) => c.id);
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setOrder(next);
  }

  async function saveOrder() {
    try {
      const r = await post<{ publish: unknown }>('categories', { action: 'reorder', ids: items.map((c) => c.id) });
      publishNote(r.publish);
      setData({ items });
      setOrder(null);
      toast('Category order saved.');
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  /** Open a form or a category's translations (null: close), after asking when the open one has unsaved changes. */
  async function show(next: number | 'new' | null, nextMode: 'edit' | 'translations' = 'edit') {
    if (next === open && (next === null || next === 'new' || nextMode === mode)) return;
    if ((formDirty || trDirty) && !(await confirmDialog({ title: 'Discard your unsaved changes?', confirm: 'Discard changes', danger: true }))) return;
    setFormDirty(false);
    setTrDirty(false);
    setOpen(next);
    setMode(nextMode);
  }

  /** A form saved its category, or was cancelled. */
  function done() {
    setOpen(null);
    reload();
  }

  async function remove(c: Category) {
    if (!(await confirmDialog({ title: `Delete the category “${c.name}”?`, body: <p>This can’t be undone.</p>, confirm: 'Delete category', danger: true }))) return;
    try {
      await post('categories', { action: 'delete', id: c.id });
      toast('Category deleted.');
      reload();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  return (
    <>
      <PageHead title="Categories">
        <button type="button" className="btn btn--primary" onClick={() => void show('new')}>
          Add category
        </button>
      </PageHead>
      <Notice>
        The order here is the order of the catalogue on the Products page. A hidden category disappears from the catalogue, but its products keep their own
        pages. The website’s menu lists the four original categories; a new category appears in the catalogue only.
      </Notice>
      <div style={{ height: 14 }} />
      {open === 'new' ? <CategoryForm category={null} onDone={done} onDirty={setFormDirty} /> : null}
      <ErrorNotice error={error} />
      {loading && !data ? (
        <Loading />
      ) : data && !items.length ? (
        <div className="panel empty">
          No categories yet. The starting catalogue hasn’t been loaded into this database (<a href="#/">see the Dashboard</a>), or add one by hand with “Add
          category”.
        </div>
      ) : (
        <div className="stack">
          {orderDirty ? (
            <div className="row row--end">
              <button type="button" className="btn btn--primary" onClick={saveOrder}>
                Save order
              </button>
            </div>
          ) : null}
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Category</th>
                  <th scope="col">Products</th>
                  <th scope="col">Shown</th>
                  <th scope="col">Translations</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((c, i) => (
                  <tr key={c.id}>
                    <td>
                      <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                        <button type="button" className="btn btn--sm btn--icon" aria-label={`Move ${c.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                          ↑
                        </button>
                        <button type="button" className="btn btn--sm btn--icon" aria-label={`Move ${c.name} down`} disabled={i === items.length - 1} onClick={() => move(i, 1)}>
                          ↓
                        </button>
                      </div>
                    </td>
                    <td>
                      <strong style={{ color: 'var(--color-white)' }}>{c.name}</strong>
                      <div className="mono">/products/#{c.slug}</div>
                    </td>
                    <td>
                      {c.counts.published} live · {c.counts.draft} draft{c.counts.trash ? ` · ${c.counts.trash} in Trash` : ''}
                    </td>
                    <td>{c.visible ? <Badge kind="live">Shown</Badge> : <Badge kind="draft">Hidden</Badge>}</td>
                    <td>
                      <TranslationDots states={c.translations} />
                    </td>
                    <td>
                      <div className="actions">
                        <button type="button" className="btn btn--sm" onClick={() => void show(open === c.id && mode === 'edit' ? null : c.id, 'edit')}>
                          Edit
                        </button>
                        <button type="button" className="btn btn--sm" onClick={() => void show(open === c.id && mode === 'translations' ? null : c.id, 'translations')}>
                          Translations
                        </button>
                        <button
                          type="button"
                          className="btn btn--sm btn--danger"
                          onClick={() => remove(c)}
                          disabled={c.counts.published + c.counts.draft + c.counts.trash > 0}
                          title={c.counts.published + c.counts.draft + c.counts.trash > 0 ? 'Only an empty category can be deleted' : undefined}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {typeof open === 'number' ? (
            mode === 'edit' ? (
              <CategoryForm key={open} category={items.find((c) => c.id === open) ?? null} onDone={done} onDirty={setFormDirty} />
            ) : (
              <section className="panel" aria-label="Category translations">
                <div className="panel__head">
                  <h2>Translations: {items.find((c) => c.id === open)?.name}</h2>
                  <button type="button" className="btn btn--sm" onClick={() => void show(null)}>
                    Close
                  </button>
                </div>
                <TranslationsPanel key={open} kind="category" id={open} onDirty={setTrDirty} />
              </section>
            )
          ) : null}
        </div>
      )}
    </>
  );
}

function CategoryForm({ category, onDone, onDirty }: { category: Category | null; onDone: () => void; onDirty: (dirty: boolean) => void }) {
  const [name, setName] = useState(category?.name ?? '');
  const [slug, setSlug] = useState(category?.slug ?? '');
  const [intro, setIntro] = useState(category?.intro_md ?? '');
  const [more, setMore] = useState(category?.more_md ?? '');
  const [note, setNote] = useState(category?.note_path ?? '');
  const [visible, setVisible] = useState(category?.visible ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const dirty =
    name !== (category?.name ?? '') ||
    (!category && slug !== '') ||
    intro !== (category?.intro_md ?? '') ||
    more !== (category?.more_md ?? '') ||
    note !== (category?.note_path ?? '') ||
    visible !== (category?.visible ?? true);
  useLeaveWarning(dirty);
  // The list asks before another form or panel replaces this one; once this form is gone, nothing here is unsaved.
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(
    () => () => {
      onDirty(false);
    },
    [onDirty],
  );

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const r = await post<{ publish?: unknown }>(
        'categories',
        category
          ? { action: 'save', id: category.id, name, intro_md: intro, more_md: more, note_path: note, visible }
          : { action: 'create', name, slug, intro_md: intro, more_md: more, note_path: note },
      );
      publishNote(r.publish);
      toast(category ? 'Category saved.' : 'Category added. It appears in the catalogue once it has a published product.');
      onDone();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel stack" onSubmit={submit} noValidate aria-label={category ? `Edit ${category.name}` : 'New category'}>
      <h2>{category ? `Edit “${category.name}”` : 'New category'}</h2>
      <div className="form-grid">
        <TextField label="Name" value={name} onChange={setName} required max={190} error={errors.name} />
        {category ? (
          <TextField label="Address" value={`/products/#${category.slug}`} onChange={() => undefined} readOnly hint="Fixed once the category exists, so links keep working." />
        ) : (
          <TextField label="Address (optional)" value={slug} onChange={(v) => setSlug(v.toLowerCase())} error={errors.slug} hint="Made from the name if left empty." />
        )}
      </div>
      <TextArea label="Introduction" value={intro} onChange={setIntro} rows={4} max={6000} error={errors.intro_md} hint={MD_CHEATSHEET} code />
      <TextArea label="More text (optional)" value={more} onChange={setMore} rows={4} max={8000} error={errors.more_md} hint="Shown behind a “More” link under the introduction." code />
      <TextField label="Technology note link (optional)" value={note} onChange={setNote} error={errors.note_path} hint="A page address such as /oled-microdisplays/." />
      {category ? <Check label="Show this category in the catalogue" checked={visible} onChange={setVisible} /> : null}
      <div className="row">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? 'Saving…' : category ? 'Save category' : 'Add category'}
        </button>
        <button type="button" className="btn" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}
