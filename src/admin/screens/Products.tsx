// The product list (10.1 #4): search, category and status filters, drag-to-reorder within a category,
// row actions, and the Trash.
import { useEffect, useMemo, useRef, useState } from 'react';
import { get, post } from '../api';
import { errorText, formatDateTime } from '../messages';
import { navigate, useLeaveWarning } from '../router';
import { useSession } from '../session';
import type { Category, ProductRow } from '../types';
import { Badge, confirmDialog, ErrorNotice, Loading, Notice, PageHead, Pager, publishNote, toast, TranslationDots, useLoad } from '../ui';

interface ListAnswer {
  items: ProductRow[];
  total: number;
  page: number;
  per: number;
  counts: { published: number; draft: number; trash: number };
}

export const TRASH_BODY = 'It disappears from the website immediately. You can restore it from the Trash.';
export const PINNED_WARNING =
  'This product has a card on the home page. While it is in the Trash, that card leads to a missing page: ask the agency to change the home page card.';

export function Products({ trash }: { trash: boolean }) {
  const { isOwner } = useSession();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(0);
  const [status, setStatus] = useState<'all' | 'published' | 'draft'>('all');
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState(0);
  const cats = useLoad(() => get<{ items: Category[] }>('categories'), []);
  const list = useLoad(
    () => get<ListAnswer>('products', { status: trash ? 'trash' : status, category: category || undefined, q: query || undefined, page, per: category && !query ? 200 : 50 }),
    [trash, status, category, query, page],
  );

  // Debounced search.
  useEffect(() => {
    const t = window.setTimeout(() => {
      setQuery(q.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [q]);

  const canReorder = !trash && category > 0 && status === 'all' && !query;
  const [order, setOrder] = useState<ProductRow[] | null>(null);
  useEffect(() => setOrder(null), [list.data]);
  // A new order that isn't saved yet: leaving the screen asks first.
  useLeaveWarning(order !== null);
  const rows = order ?? list.data?.items ?? [];
  const dragFrom = useRef<number | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);

  function move(from: number, to: number) {
    const next = [...rows];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it);
    setOrder(next);
  }

  async function saveOrder() {
    try {
      const r = await post<{ publish: unknown }>('products', { action: 'reorder', category_id: category, ids: rows.map((r) => r.id) });
      publishNote(r.publish);
      toast('Order saved. The catalogue shows the new order.');
      list.reload();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  async function act(p: ProductRow, action: 'publish' | 'unpublish' | 'trash' | 'restore' | 'delete' | 'duplicate') {
    if (action === 'trash') {
      const ok = await confirmDialog({
        title: `Move “${p.name}” to the Trash?`,
        body: (
          <>
            <p>{TRASH_BODY}</p>
            {p.pinned ? <Notice kind="warn">{PINNED_WARNING}</Notice> : null}
          </>
        ),
        confirm: 'Move to Trash',
        danger: true,
      });
      if (!ok) return;
    }
    if (action === 'delete') {
      const ok = await confirmDialog({
        title: `Delete “${p.name}” permanently?`,
        body: <p>The product, its translations and its uploaded images and documents are deleted for good. This can’t be undone.</p>,
        confirm: 'Delete permanently',
        danger: true,
      });
      if (!ok) return;
    }
    setBusyId(p.id);
    try {
      const r = await post<{ publish?: unknown; id?: number }>('products', { action, id: p.id });
      publishNote(r.publish);
      if (action === 'duplicate' && r.id) {
        toast('Copy created as a draft.');
        navigate(`/products/${r.id}`);
        return;
      }
      toast(
        {
          publish: `“${p.name}” is live.`,
          unpublish: `“${p.name}” is now a draft and no longer on the website.`,
          trash: `“${p.name}” moved to the Trash.`,
          restore: `“${p.name}” restored.`,
          delete: `“${p.name}” deleted permanently.`,
          duplicate: '',
        }[action],
      );
      list.reload();
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusyId(0);
    }
  }

  const counts = list.data?.counts;
  const catOptions = useMemo(() => cats.data?.items ?? [], [cats.data]);
  // No product at all, not even in the Trash: the starting catalogue was never loaded into this database.
  const noProducts = !trash && !query && category === 0 && status === 'all' && counts !== undefined && counts.published + counts.draft + counts.trash === 0;

  return (
    <>
      <PageHead title={trash ? 'Trash' : 'Products'} kicker={trash ? 'Products' : undefined}>
        {!trash ? (
          <a className="btn btn--primary" href="#/products/new">
            Add product
          </a>
        ) : null}
      </PageHead>

      <div className="tabs" role="navigation" aria-label="Product lists">
        <a className="tab" href="#/products" aria-current={!trash ? 'page' : undefined}>
          Products {counts ? <span className="mono">{counts.published + counts.draft}</span> : null}
        </a>
        <a className="tab" href="#/products/trash" aria-current={trash ? 'page' : undefined}>
          Trash {counts ? <span className="mono">{counts.trash}</span> : null}
        </a>
      </div>

      <div className="row" style={{ marginBottom: 14 }} role="search">
        <div className="field" style={{ flex: '1 1 240px' }}>
          <label className="sr-only" htmlFor="p-search">
            Search products
          </label>
          <input id="p-search" className="input" type="search" placeholder="Search by name, address or SKU" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="field">
          <label className="sr-only" htmlFor="p-cat">
            Category
          </label>
          <select id="p-cat" className="select" value={category} onChange={(e) => (setCategory(Number(e.target.value)), setPage(1))}>
            <option value={0}>All categories</option>
            {catOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        {!trash ? (
          <div className="field">
            <label className="sr-only" htmlFor="p-status">
              Status
            </label>
            <select id="p-status" className="select" value={status} onChange={(e) => (setStatus(e.target.value as typeof status), setPage(1))}>
              <option value="all">Published and drafts</option>
              <option value="published">Published only {counts ? `(${counts.published})` : ''}</option>
              <option value="draft">Drafts only {counts ? `(${counts.draft})` : ''}</option>
            </select>
          </div>
        ) : null}
      </div>

      {!trash && !canReorder ? <p className="field__hint" style={{ marginBottom: 10 }}>To change the order products appear in, choose one category above (with “Published and drafts” and no search).</p> : null}
      {canReorder ? (
        <div className="row row--between" style={{ marginBottom: 10 }}>
          <p className="field__hint">Drag rows by their handle, or use the arrow buttons, then save the order.</p>
          <button type="button" className="btn btn--primary btn--sm" onClick={saveOrder} disabled={!order}>
            Save order
          </button>
        </div>
      ) : null}

      <ErrorNotice error={list.error} />
      {list.loading && !list.data ? (
        <Loading />
      ) : rows.length === 0 ? (
        <div className="panel empty">
          {trash ? (
            'The Trash is empty.'
          ) : query ? (
            'No product matches this search.'
          ) : noProducts ? (
            <>
              No products yet. The starting catalogue hasn’t been loaded into this database (<a href="#/">see the Dashboard</a>), or add one by hand:{' '}
              <a href="#/categories">start with a category</a>.
            </>
          ) : (
            'No products here yet.'
          )}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                {canReorder ? <th scope="col">Order</th> : null}
                <th scope="col">
                  <span className="sr-only">Image</span>
                </th>
                <th scope="col">Product</th>
                <th scope="col">Category</th>
                <th scope="col">Status</th>
                <th scope="col">Translations</th>
                <th scope="col">{trash ? 'Trashed' : 'Updated'}</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p, i) => (
                <tr
                  key={p.id}
                  className={`${dragFrom.current === i ? 'is-dragging' : ''} ${dropAt === i ? 'is-drop' : ''}`}
                  draggable={canReorder}
                  onDragStart={(e) => {
                    dragFrom.current = i;
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    if (dragFrom.current === null) return;
                    e.preventDefault();
                    setDropAt(i);
                  }}
                  onDragLeave={() => setDropAt(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragFrom.current !== null && dragFrom.current !== i) move(dragFrom.current, i);
                    dragFrom.current = null;
                    setDropAt(null);
                  }}
                  onDragEnd={() => {
                    dragFrom.current = null;
                    setDropAt(null);
                  }}
                >
                  {canReorder ? (
                    <td>
                      <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                        <span aria-hidden="true" className="mono" style={{ cursor: 'grab', padding: '0 4px' }}>
                          ⋮⋮
                        </span>
                        <button type="button" className="btn btn--sm btn--icon" aria-label={`Move ${p.name} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                          ↑
                        </button>
                        <button type="button" className="btn btn--sm btn--icon" aria-label={`Move ${p.name} down`} disabled={i === rows.length - 1} onClick={() => move(i, i + 1)}>
                          ↓
                        </button>
                      </div>
                    </td>
                  ) : null}
                  <td>{p.thumb ? <img className="thumb" src={p.thumb} alt="" loading="lazy" /> : <span className="thumb thumb--empty">No image</span>}</td>
                  <td>
                    {trash ? (
                      <strong>{p.name}</strong>
                    ) : (
                      <a className="strong" href={`#/products/${p.id}`}>
                        {p.name}
                      </a>
                    )}
                    <div className="mono">/product/{p.slug}/</div>
                  </td>
                  <td>{p.category.name}</td>
                  <td>{p.trashed ? <Badge kind="trash">In Trash</Badge> : p.status === 'published' ? <Badge kind="live">Live</Badge> : <Badge kind="draft">Draft</Badge>}</td>
                  <td>
                    <TranslationDots states={p.translations} />
                  </td>
                  <td className="muted">{formatDateTime(trash ? p.deleted_at : p.updated_at)}</td>
                  <td>
                    <div className="actions">
                      {trash ? (
                        <>
                          <button type="button" className="btn btn--sm" disabled={busyId === p.id} onClick={() => act(p, 'restore')}>
                            Restore
                          </button>
                          {isOwner ? (
                            <button type="button" className="btn btn--sm btn--danger" disabled={busyId === p.id} onClick={() => act(p, 'delete')}>
                              Delete permanently
                            </button>
                          ) : null}
                        </>
                      ) : (
                        <>
                          <a className="btn btn--sm" href={`#/products/${p.id}`} aria-label={`Edit ${p.name}`}>
                            Edit
                          </a>
                          <button type="button" className="btn btn--sm" disabled={busyId === p.id} onClick={() => act(p, 'duplicate')} aria-label={`Duplicate ${p.name}`}>
                            Duplicate
                          </button>
                          <button
                            type="button"
                            className="btn btn--sm"
                            disabled={busyId === p.id}
                            onClick={() => act(p, p.status === 'published' ? 'unpublish' : 'publish')}
                            aria-label={`${p.status === 'published' ? 'Unpublish' : 'Publish'} ${p.name}`}
                          >
                            {p.status === 'published' ? 'Unpublish' : 'Publish'}
                          </button>
                          <button type="button" className="btn btn--sm btn--danger" disabled={busyId === p.id} onClick={() => act(p, 'trash')} aria-label={`Move ${p.name} to the Trash`}>
                            Trash
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.data && !canReorder ? <Pager page={list.data.page} per={list.data.per} total={list.data.total} onPage={setPage} /> : null}
    </>
  );
}
