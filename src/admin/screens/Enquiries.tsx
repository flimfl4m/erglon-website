// Enquiries (10.1 #7): filters by form and status, detail view, handled / spam / note / delete, CSV export.
import { useEffect, useState } from 'react';
import { adminUrl, get, post } from '../api';
import { errorText, formatDateTime, LANG_NAMES } from '../messages';
import { navigate } from '../router';
import { useSession } from '../session';
import { Badge, confirmDialog, ErrorNotice, Loading, PageHead, Pager, toast, useLoad } from '../ui';

interface EnquiryRow {
  id: number;
  form: string;
  form_label: string;
  status: 'new' | 'handled' | 'spam';
  name: string;
  email: string;
  company: string | null;
  topic: string | null;
  topic_label: string | null;
  product_name: string | null;
  locale: string;
  created_at: string;
  mail_sent: boolean;
  excerpt: string;
}

interface EnquiryFull extends EnquiryRow {
  phone: string | null;
  country: string | null;
  product_id: number | null;
  message: string | null;
  extra: Record<string, unknown>;
  page_path: string | null;
  consent_at: string | null;
  admin_note: string | null;
  handled_at: string | null;
  handled_by: string | null;
}

const STATUS_LABEL = { new: 'New', handled: 'Handled', spam: 'Spam' } as const;

export function Enquiries() {
  const [status, setStatus] = useState<'new' | 'handled' | 'spam' | 'all'>('new');
  const [form, setForm] = useState('');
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
  const { data, error, loading } = useLoad(
    () =>
      get<{ items: EnquiryRow[]; total: number; page: number; per: number; counts: Record<string, number>; forms: Record<string, string> }>('enquiries', {
        status,
        form,
        q: query,
        page,
      }),
    [status, form, query, page],
  );

  return (
    <>
      <PageHead title="Enquiries">
        <a className="btn" href={adminUrl('enquiries', { export: 'csv', status, form, q: query })} download>
          Export CSV
        </a>
      </PageHead>
      <div className="tabs" role="tablist" aria-label="Status">
        {(['new', 'handled', 'spam', 'all'] as const).map((s) => (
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
            {s === 'all' ? 'All' : STATUS_LABEL[s]} {data && s !== 'all' ? <span className="mono">{data.counts[s] ?? 0}</span> : null}
          </button>
        ))}
      </div>
      <div className="row" style={{ marginBottom: 14 }} role="search">
        <div className="field" style={{ flex: '1 1 240px' }}>
          <label className="sr-only" htmlFor="e-search">
            Search enquiries
          </label>
          <input id="e-search" className="input" type="search" placeholder="Search name, email, company, product or message" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="field">
          <label className="sr-only" htmlFor="e-form">
            Form
          </label>
          <select
            id="e-form"
            className="select"
            value={form}
            onChange={(e) => {
              setForm(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All forms</option>
            {Object.entries(data?.forms ?? {}).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
      </div>
      <ErrorNotice error={error} />
      {loading && !data ? (
        <Loading />
      ) : !data?.items.length ? (
        <div className="panel empty">{status === 'new' ? 'No new enquiries. All caught up.' : 'Nothing here.'}</div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Received</th>
                <th scope="col">From</th>
                <th scope="col">Form</th>
                <th scope="col">About</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.id}>
                  <td className="muted" style={{ whiteSpace: 'nowrap' }}>
                    {formatDateTime(r.created_at)}
                  </td>
                  <td>
                    <a className="strong" href={`#/enquiries/${r.id}`}>
                      {r.name}
                    </a>
                    <div className="muted">{r.company ? `${r.company} · ` : ''}{r.email}</div>
                  </td>
                  <td>{r.form_label}</td>
                  <td>
                    {r.product_name ?? r.topic_label ?? ''}
                    {r.excerpt ? <div className="muted">{r.excerpt}</div> : null}
                  </td>
                  <td>
                    <Badge kind={r.status}>{STATUS_LABEL[r.status]}</Badge>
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

export function EnquiryDetail({ id }: { id: number }) {
  const { refreshCounts } = useSession();
  const { data, error, loading, setData } = useLoad(() => get<{ enquiry: EnquiryFull }>('enquiries', { id }), [id]);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const e = data?.enquiry;

  async function act(action: 'handled' | 'reopen' | 'spam' | 'note' | 'delete') {
    if (action === 'delete' && !(await confirmDialog({ title: 'Delete this enquiry?', body: <p>It is removed for good.</p>, confirm: 'Delete', danger: true }))) return;
    setBusy(true);
    try {
      const r = await post<{ enquiry?: EnquiryFull }>('enquiries', { action, id, note: note ?? '' });
      refreshCounts();
      if (action === 'delete') {
        toast('Enquiry deleted.');
        navigate('/enquiries', { force: true });
        return;
      }
      if (r.enquiry) setData({ enquiry: r.enquiry });
      if (action === 'note') setNote(null);
      toast({ handled: 'Marked as handled.', reopen: 'Marked as new.', spam: 'Marked as spam.', note: 'Note saved.', delete: '' }[action]);
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) return <Loading />;
  if (error) return <ErrorNotice error={error} />;
  if (!e) return null;
  const extra = Object.entries(e.extra ?? {}).filter(([, v]) => v !== null && v !== '' && !(Array.isArray(v) && !v.length));
  const subject = `Re: your enquiry to ERGLON${e.product_name ? ` about ${e.product_name}` : ''}`;

  return (
    <>
      <PageHead title={e.name} kicker={<a href="#/enquiries">← Enquiries</a>}>
        <a className="btn btn--primary" href={`mailto:${encodeURIComponent(e.email)}?subject=${encodeURIComponent(subject)}`}>
          Reply by email
        </a>
      </PageHead>
      <div className="grid-2">
        <section className="panel stack" aria-labelledby="e-msg">
          <div className="row row--between">
            <h2 id="e-msg">{e.form_label}</h2>
            <Badge kind={e.status}>{STATUS_LABEL[e.status]}</Badge>
          </div>
          {e.message ? <div className="message">{e.message}</div> : <p className="muted">No message.</p>}
          <dl className="kv">
            <dt>Received</dt>
            <dd>{formatDateTime(e.created_at)}</dd>
            <dt>Email</dt>
            <dd>
              <a href={`mailto:${encodeURIComponent(e.email)}`}>{e.email}</a>
            </dd>
            {e.phone ? (
              <>
                <dt>Phone</dt>
                <dd>
                  <a href={`tel:${e.phone.replace(/[^+0-9]/g, '')}`}>{e.phone}</a>
                </dd>
              </>
            ) : null}
            {e.company ? (
              <>
                <dt>Company</dt>
                <dd>{e.company}</dd>
              </>
            ) : null}
            {e.country ? (
              <>
                <dt>Country</dt>
                <dd>{e.country}</dd>
              </>
            ) : null}
            {e.topic_label ? (
              <>
                <dt>Topic</dt>
                <dd>{e.topic_label}</dd>
              </>
            ) : null}
            {e.product_name ? (
              <>
                <dt>Product</dt>
                <dd>{e.product_id ? <a href={`#/products/${e.product_id}`}>{e.product_name}</a> : e.product_name}</dd>
              </>
            ) : null}
            {extra.map(([k, v]) => (
              <span key={k} style={{ display: 'contents' }}>
                <dt>{k.replace(/_/g, ' ')}</dt>
                <dd>{Array.isArray(v) ? v.join(', ') : String(v)}</dd>
              </span>
            ))}
            <dt>Language</dt>
            <dd>{LANG_NAMES[e.locale] ?? 'English'}</dd>
            <dt>Sent from</dt>
            <dd>{e.page_path ?? '—'}</dd>
            <dt>Email to the team</dt>
            <dd>{e.mail_sent ? 'Sent' : 'Not sent (the server’s mail failed): this inbox is the only copy'}</dd>
            {e.handled_at ? (
              <>
                <dt>{e.status === 'spam' ? 'Marked spam' : 'Handled'}</dt>
                <dd>
                  {formatDateTime(e.handled_at)} {e.handled_by ? `by ${e.handled_by}` : ''}
                </dd>
              </>
            ) : null}
          </dl>
        </section>
        <section className="panel stack" aria-labelledby="e-act">
          <h2 id="e-act">Actions</h2>
          <div className="row">
            {e.status === 'new' ? (
              <button type="button" className="btn btn--primary" disabled={busy} onClick={() => act('handled')}>
                Mark handled
              </button>
            ) : (
              <button type="button" className="btn" disabled={busy} onClick={() => act('reopen')}>
                Mark as new
              </button>
            )}
            {e.status !== 'spam' ? (
              <button type="button" className="btn" disabled={busy} onClick={() => act('spam')}>
                Mark spam
              </button>
            ) : null}
            <button type="button" className="btn btn--danger" disabled={busy} onClick={() => act('delete')}>
              Delete
            </button>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="e-note">
              Internal note
            </label>
            <textarea id="e-note" className="textarea" rows={5} maxLength={5000} value={note ?? e.admin_note ?? ''} onChange={(ev) => setNote(ev.target.value)} />
            <span className="field__hint">Only admins see this.</span>
          </div>
          <div>
            <button type="button" className="btn" disabled={busy || note === null || note === (e.admin_note ?? '')} onClick={() => act('note')}>
              Save note
            </button>
          </div>
        </section>
      </div>
    </>
  );
}
