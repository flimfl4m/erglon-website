// Activity: the audit log.
import { useState } from 'react';
import { get } from '../api';
import { formatDateTime } from '../messages';
import { ActivityText, ErrorNotice, Loading, PageHead, Pager, useLoad } from '../ui';

interface Entry {
  id: number;
  at: string;
  user: string | null;
  action: string;
  entity: string | null;
  entity_id: number | null;
  detail: Record<string, unknown>;
}

/** The filter's choices: what the log names an entry's subject, and how the list reads. */
const ENTITIES: readonly (readonly [string, string])[] = [
  ['product', 'Products'],
  ['category', 'Categories'],
  ['news', 'News'],
  ['enquiry', 'Enquiries'],
  ['user', 'Users'],
  ['subscriber', 'Subscribers'],
  ['settings', 'Settings'],
  ['site', 'The site'],
];

function describe(e: Entry): string {
  const d = e.detail as Record<string, unknown>;
  const bits: string[] = [];
  for (const k of ['name', 'slug', 'title', 'label', 'email', 'lang', 'role']) if (typeof d[k] === 'string') bits.push(`${k}: ${d[k] as string}`);
  if (Array.isArray(d.fields) && d.fields.length) bits.push(`fields: ${(d.fields as string[]).join(', ')}`);
  return bits.join(' · ');
}

export function Activity() {
  const [page, setPage] = useState(1);
  const [entity, setEntity] = useState('');
  const { data, error, loading } = useLoad(() => get<{ items: Entry[]; total: number; page: number; per: number }>('activity', { page, entity }), [page, entity]);

  return (
    <>
      <PageHead title="Activity" />
      <div className="row" style={{ marginBottom: 14 }}>
        <label className="sr-only" htmlFor="a-entity">
          Show
        </label>
        <select
          id="a-entity"
          className="select"
          style={{ maxWidth: 240 }}
          value={entity}
          onChange={(e) => {
            setEntity(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Everything</option>
          {ENTITIES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <ErrorNotice error={error} />
      {loading && !data ? (
        <Loading />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Who</th>
                <th scope="col">What</th>
                <th scope="col">Details</th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((e) => (
                <tr key={e.id}>
                  <td className="muted" style={{ whiteSpace: 'nowrap' }}>
                    {formatDateTime(e.at)}
                  </td>
                  <td>{e.user ?? <span className="muted">System / visitor</span>}</td>
                  <td>
                    <ActivityText e={e} />
                  </td>
                  <td className="muted">{describe(e)}</td>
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
