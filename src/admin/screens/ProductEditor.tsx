// The product editor (10.2): Details · Specifications · Media · Documents · Translations.
// Save keeps a draft; Publish makes it public. Optimistic locking on the product's revision.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { get, post, ApiError } from '../api';
import { errorText, fieldErrors, formatDateTime } from '../messages';
import { navigate, useLeaveWarning } from '../router';
import { useSession } from '../session';
import type { Category, Product, ProductDoc, ProductImage } from '../types';
import { Badge, ConflictNotice, confirmDialog, ErrorNotice, Loading, Notice, PageHead, publishNote, TabPanel, Tabs, toast, type TabItem } from '../ui';
import { Details } from '../editor/Details';
import { Specs } from '../editor/Specs';
import { Media } from '../editor/Media';
import { Documents } from '../editor/Documents';
import { TranslationsPanel } from '../editor/Translations';
import { emptyDraft, tabOfError, toBody, toDraft, type Draft } from '../editor/draft';
import { PINNED_WARNING, TRASH_BODY } from './Products';

const TABS = [
  { id: 'details', label: 'Details' },
  { id: 'specs', label: 'Specifications' },
  { id: 'media', label: 'Media' },
  { id: 'documents', label: 'Documents' },
  { id: 'translations', label: 'Translations' },
] as const;

type Option = { id: number; name: string; slug: string; status: string };

export function ProductEditor({ id, tab }: { id: number | null; tab: string }) {
  const { refreshCounts } = useSession();
  const [product, setProduct] = useState<Product | null>(null);
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [options, setOptions] = useState<Option[]>([]);
  const [draft, setDraft] = useState<Draft | null>(id === null ? emptyDraft() : null);
  const [baseline, setBaseline] = useState<string>(id === null ? JSON.stringify(emptyDraft()) : '');
  const [loadError, setLoadError] = useState<unknown>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);
  // The Media, Documents and Translations tabs keep unsaved changes of their own (Details and Specifications share the
  // draft): opening another tab, or leaving, loses them.
  const [mediaDirty, setMediaDirty] = useState(false);
  const [docsDirty, setDocsDirty] = useState(false);
  const [trDirty, setTrDirty] = useState(false);
  // A new product has only Details and Specifications until it is saved.
  const current = TABS.some((t) => t.id === tab) && (id !== null || tab === 'details' || tab === 'specs') ? tab : 'details';

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [cats, opts, p] = await Promise.all([
        get<{ items: Category[] }>('categories'),
        get<{ items: Option[] }>('products', { options: 1 }),
        id === null ? Promise.resolve(null) : get<{ product: Product }>('products', { id }),
      ]);
      setCategories(cats.items);
      setOptions(opts.items);
      if (p) {
        setProduct(p.product);
        const d = toDraft(p.product);
        setDraft(d);
        setBaseline(JSON.stringify(d));
        setConflict(false);
      } else if (id === null) {
        const d = emptyDraft(cats.items[0]?.id ?? 0);
        setDraft(d);
        setBaseline(JSON.stringify(d));
      }
    } catch (e) {
      setLoadError(e);
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  const dirty = draft !== null && JSON.stringify(draft) !== baseline;
  useLeaveWarning(dirty || mediaDirty || docsDirty || trDirty);
  const set = useCallback((patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d)), []);

  const tabDirty: Record<string, boolean> = { media: mediaDirty, documents: docsDirty, translations: trDirty };
  function clearTabDirty(t: string) {
    if (t === 'media') setMediaDirty(false);
    if (t === 'documents') setDocsDirty(false);
    if (t === 'translations') setTrDirty(false);
  }

  /** Open another tab. Leaving a tab with unsaved changes of its own asks first: they are lost when it closes. */
  async function go(t: string) {
    if (t === current) return;
    if (tabDirty[current]) {
      const ok = await confirmDialog({
        title: 'Discard the unsaved changes on this tab?',
        body: <p>What you typed in Details and Specifications stays; only this tab’s unsaved changes are lost.</p>,
        confirm: 'Discard changes',
        danger: true,
      });
      if (!ok) return;
      clearTabDirty(current);
    }
    navigate(id === null ? `/products/new${t === 'details' ? '' : `/${t}`}` : `/products/${id}${t === 'details' ? '' : `/${t}`}`, { force: true });
  }

  function showErrors(e: unknown) {
    const f = fieldErrors(e);
    setErrors(f);
    if (e instanceof ApiError && e.code === 'conflict') setConflict(true);
    const first = Object.keys(f)[0];
    if (first && tabOfError(first) !== current && (current === 'details' || current === 'specs')) void go(tabOfError(first));
    toast(errorText(e), 'error');
  }

  /** Save the English fields. Returns the saved product, or null on failure. */
  async function save(): Promise<Product | null> {
    if (!draft) return null;
    setBusy(true);
    setErrors({});
    try {
      if (id === null) {
        const r = await post<{ id: number; product: Product }>('products', { action: 'create', ...toBody(draft) });
        setBaseline(JSON.stringify(draft));
        toast('Saved as a draft. Add images and documents, then publish.');
        navigate(`/products/${r.id}`, { replace: true, force: true });
        return r.product;
      }
      const r = await post<{ product: Product; publish: unknown }>('products', { action: 'save', id, revision: product?.revision, ...toBody(draft) });
      publishNote(r.publish);
      setProduct(r.product);
      const d = toDraft(r.product);
      setDraft(d);
      setBaseline(JSON.stringify(d));
      toast(r.product.status === 'published' ? 'Saved. The live page is updated.' : 'Saved.');
      return r.product;
    } catch (e) {
      showErrors(e);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(action: 'publish' | 'unpublish') {
    if (!product) return;
    let rev = product.revision;
    if (dirty) {
      const saved = await save();
      if (!saved) return;
      rev = saved.revision;
    }
    setBusy(true);
    try {
      const r = await post<{ product: Product; publish: unknown }>('products', { action, id: product.id, revision: rev });
      publishNote(r.publish);
      setProduct(r.product);
      toast(action === 'publish' ? `Published. Live at ${r.product.url}` : 'Unpublished. It is a draft again and no longer on the website.');
    } catch (e) {
      showErrors(e);
    } finally {
      setBusy(false);
    }
  }

  async function trash() {
    if (!product) return;
    const ok = await confirmDialog({
      title: `Move “${product.name}” to the Trash?`,
      body: (
        <>
          <p>{TRASH_BODY}</p>
          {product.pinned ? <Notice kind="warn">{PINNED_WARNING}</Notice> : null}
        </>
      ),
      confirm: 'Move to Trash',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await post<{ publish: unknown }>('products', { action: 'trash', id: product.id, revision: product.revision });
      publishNote(r.publish);
      setBaseline(JSON.stringify(draft));
      setMediaDirty(false);
      setDocsDirty(false);
      setTrDirty(false);
      toast(`“${product.name}” moved to the Trash.`);
      refreshCounts();
      navigate('/products', { replace: true, force: true });
    } catch (e) {
      showErrors(e);
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    if (!product) return;
    try {
      await post('products', { action: 'restore', id: product.id, revision: product.revision });
      toast('Restored.');
      void load();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  const onImages = useCallback((images: ProductImage[], revision: number) => setProduct((p) => (p ? { ...p, images, revision } : p)), []);
  const onDocs = useCallback((documents: ProductDoc[], revision: number | null) => setProduct((p) => (p ? { ...p, documents, revision: revision ?? p.revision } : p)), []);
  const catName = useMemo(() => categories?.find((c) => c.id === draft?.category_id)?.name, [categories, draft?.category_id]);

  if (loadError) return <ErrorNotice error={loadError} />;
  if (!draft || !categories || (id !== null && !product)) return <Loading />;

  const isNew = id === null;
  const live = product?.status === 'published' && !product.trashed;
  // Every product belongs to a category: with none in the database, a new product can't be saved.
  const noCategory = categories.length === 0;
  const tabs: TabItem[] = TABS.map((t) => {
    const disabled = isNew && t.id !== 'details' && t.id !== 'specs';
    const count = !product ? null : t.id === 'media' ? product.images.length : t.id === 'documents' ? product.documents.length : null;
    return {
      id: t.id,
      label:
        count === null ? (
          t.label
        ) : (
          <>
            {t.label}
            <span className="mono">{count}</span>
          </>
        ),
      disabled,
      title: disabled ? 'Save the product first' : undefined,
    };
  });

  return (
    <>
      <PageHead title={isNew ? 'Add product' : product!.name} kicker={<a href="#/products">← Products</a>}>
        {!isNew && live ? (
          <a className="btn" href={product!.url} target="_blank" rel="noopener">
            View on the website
          </a>
        ) : null}
      </PageHead>

      {product?.trashed ? (
        <Notice kind="warn">
          This product is in the Trash and not on the website.{' '}
          <button type="button" className="btn btn--sm" onClick={restore}>
            Restore it
          </button>
        </Notice>
      ) : null}
      {conflict ? (
        <ConflictNotice
          what="product"
          onLoad={() => {
            setBaseline(JSON.stringify(draft));
            void load();
          }}
        />
      ) : null}
      {noCategory ? (
        <Notice kind="warn">
          Add a category first: every product belongs to one. <a href="#/categories">Go to Categories</a>.
        </Notice>
      ) : null}

      <div className="editor-status" style={{ margin: '4px 0 14px' }}>
        {isNew ? <Badge kind="draft">New</Badge> : product!.trashed ? <Badge kind="trash">In Trash</Badge> : live ? <Badge kind="live">Live</Badge> : <Badge kind="draft">Draft</Badge>}
        {live ? (
          <span>
            Live at{' '}
            <a href={product!.url} target="_blank" rel="noopener">
              {product!.url}
            </a>
          </span>
        ) : null}
        {catName ? <span className="muted">· {catName}</span> : null}
        {!isNew ? <span className="muted">· Last saved {formatDateTime(product!.updated_at)}</span> : null}
      </div>

      <Tabs idBase="product" label="Product sections" items={tabs} current={current} onSelect={(t) => void go(t)} />

      <TabPanel idBase="product" current={current}>
        {current === 'details' ? (
          <Details
            draft={draft}
            set={set}
            errors={errors}
            categories={categories}
            options={options}
            selfId={id}
            published={Boolean(product?.published_at)}
            savedSlug={product?.slug ?? null}
            slugTouched={slugTouched}
            onSlugTouched={() => setSlugTouched(true)}
          />
        ) : null}
        {current === 'specs' ? <Specs draft={draft} set={set} errors={errors} /> : null}
        {current === 'media' && product ? (
          <Media productId={product.id} productName={product.name} images={product.images} revision={product.revision} onChange={onImages} onDirty={setMediaDirty} />
        ) : null}
        {current === 'documents' && product ? (
          <Documents productId={product.id} documents={product.documents} revision={product.revision} onChange={onDocs} onDirty={setDocsDirty} />
        ) : null}
        {current === 'translations' && product ? (
          <>
            {dirty ? <Notice kind="warn">You have unsaved English changes. Save them first: translations are checked against the saved English.</Notice> : null}
            <TranslationsPanel kind="product" id={product.id} onDirty={setTrDirty} />
          </>
        ) : null}
      </TabPanel>

      {current === 'details' || current === 'specs' || !isNew ? (
        <div className="sticky-bar">
          <span className="muted">{dirty ? 'Unsaved changes' : isNew ? 'Not saved yet' : 'All changes saved'}</span>
          <div className="row">
            {!isNew && !product!.trashed ? (
              <button type="button" className="btn btn--danger" onClick={trash} disabled={busy}>
                Move to Trash
              </button>
            ) : null}
            {(current === 'details' || current === 'specs') && (dirty || isNew) ? (
              <button type="button" className="btn" onClick={() => void save()} disabled={busy || !dirty || noCategory}>
                {busy ? 'Saving…' : isNew ? 'Save draft' : 'Save'}
              </button>
            ) : null}
            {!isNew && !product!.trashed ? (
              live ? (
                <button type="button" className="btn" onClick={() => void setStatus('unpublish')} disabled={busy}>
                  Unpublish
                </button>
              ) : (
                <button type="button" className="btn btn--primary" onClick={() => void setStatus('publish')} disabled={busy}>
                  {dirty ? 'Save and publish' : 'Publish'}
                </button>
              )
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
