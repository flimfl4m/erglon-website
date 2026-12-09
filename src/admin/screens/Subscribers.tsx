// Newsletter subscribers (owners): list, export CSV, remove.
import { useEffect, useState } from 'react';
import { adminUrl, get, post } from '../api';
import { errorText, formatDateTime, LANG_NAMES } from '../messages';
import { Badge, confirmDialog, ErrorNotice, Loading, PageHead, Pager, toast, useLoad } from '../ui';

interface Sub {
  id: number;
  email: string;
  locale: string;
  status: 'subscribed' | 'unsubscribed';
  consent_at: string | null;
  created_at: string;
}

export function Subscribers() {
  const [status, setStatus] = useState<'subscribed' | 'unsubscribed' | 'all'>('subscribed');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = window.setTimeout(() => {
      setQuery(q.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [q]);
  const { data, error, loading, reload } = useLoad(() => get<{ items: Sub[]; total: number; page: number; per: number; counts: Record<string, number> }>('subscribers', { status, q: query, page }), [status, query, page]);

  async function remove(s: Sub) {
    if (!(await confirmDialog({ title: `Remove ${s.email}?`, body: <p>The address is deleted from the list for good.</p>, confirm: 'Remove', danger: true }))) return;
    try {
      await post('subscribers', { action: 'remove', id: s.id });
      toast('Removed.');
      reload();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  return (
    <>
      <PageHead title="Subscribers">
        <a className="btn" href={adminUrl('subscribers', { export: 'csv', status, q: query })} download>
          Export CSV
        </a>
      </PageHead>
      <div className="tabs" role="tablist" aria-label="Status">
        {(['subscribed', 'unsubscribed', 'all'] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            className="tab"
            aria-selected={status === s}
            onClick={() => {
              setStatus(s);
              setPage(1);
            }}
          >
            {s === 'all' ? 'All' : s === 'subscribed' ? 'Subscribed' : 'Unsubscribed'} {data && s !== 'all' ? <span className="mono">{data.counts[s] ?? 0}</span> : null}
          </button>
        ))}
      </div>
      <div className="row" style={{ marginBottom: 14 }} role="search">
        <label className="sr-only" htmlFor="s-search">
          Search by email
        </label>
        <input id="s-search" className="input" type="search" placeholder="Search by email" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 420 }} />
      </div>
      <ErrorNotice error={error} />
      {loading && !data ? (
        <Loading />
      ) : !data?.items.length ? (
        <div className="panel empty">No subscribers here.</div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Email</th>
                <th scope="col">Language</th>
                <th scope="col">Status</th>
                <th scope="col">Signed up</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((s) => (
                <tr key={s.id}>
                  <td>{s.email}</td>
                  <td>{LANG_NAMES[s.locale] ?? 'English'}</td>
                  <td>{s.status === 'subscribed' ? <Badge kind="live">Subscribed</Badge> : <Badge kind="draft">Unsubscribed</Badge>}</td>
                  <td className="muted">{formatDateTime(s.created_at)}</td>
                  <td>
                    <div className="actions">
                      <button type="button" className="btn btn--sm btn--danger" onClick={() => remove(s)} aria-label={`Remove ${s.email}`}>
                        Remove
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data ? <Pager page={data.page} per={data.per} total={data.total} onPage={setPage} /> : null}
    </>
  );
}
