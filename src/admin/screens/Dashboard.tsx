import { useState } from 'react';
import { get, post } from '../api';
import { errorText, formatBytes, formatDateTime, message } from '../messages';
import { useSession } from '../session';
import { ActivityText, Badge, ErrorNotice, Loading, Notice, PageHead, toast, useLoad } from '../ui';

interface DashboardData {
  products: { published: number; draft: number; trash: number };
  /** Every category, hidden ones included. None: the starting catalogue was never loaded into this database. */
  categories: number;
  /** null while the database has no news tables (until the site's database update runs). */
  news: { published: number; draft: number; trash: number; untranslated: number } | null;
  enquiries_new: number;
  subscribers: number;
  publisher: {
    active: boolean;
    build: string | null;
    built: string | null;
    published_build: string | null;
    last_run: string | null;
    files: number;
    writable: boolean;
    /** How each part of the site (catalog, news) went at the last publish: ok, unavailable or failed. */
    parts: Record<string, string> | null;
  };
  server: { gd: boolean; webp: boolean; jpeg: boolean; php: string; uploads_writable: boolean; upload_limit: number; curl: boolean };
  translator: string;
  recent: { at: string; user: string | null; action: string; entity: string | null; entity_id: number | null }[];
}

export function Dashboard() {
  const { isOwner } = useSession();
  const { data, error, loading, reload, setData } = useLoad(() => get<DashboardData>('dashboard'), []);
  const [busy, setBusy] = useState(false);

  async function republish() {
    setBusy(true);
    try {
      const r = await post<{ publish: { written?: number; unchanged?: number; removed?: number } }>('dashboard', { action: 'republish' });
      toast(`Pages republished: ${r.publish.written ?? 0} written, ${r.publish.unchanged ?? 0} unchanged, ${r.publish.removed ?? 0} removed.`);
      reload();
    } catch (e) {
      const answer = (e as { data?: { publish?: { error?: string }; publisher?: DashboardData['publisher'] } }).data;
      const code = answer?.publish?.error;
      toast(code ? message(code) : errorText(e), 'error');
      // A failed publish answers with the publisher's state: the panel shows which part failed.
      if (answer?.publisher && data) setData({ ...data, publisher: answer.publisher });
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) return <Loading />;
  if (error) return <ErrorNotice error={error} />;
  if (!data) return null;
  const p = data.publisher;
  const catalogFailed = p.active && p.parts?.catalog === 'failed';
  const newsFailed = p.active && p.parts?.news === 'failed';
  const inSync = p.active && p.build === p.published_build && !catalogFailed && !newsFailed;
  const emptyCatalogue = data.categories === 0;

  return (
    <>
      <PageHead title="Dashboard">
        <a className="btn btn--primary" href="#/products/new">
          Add product
        </a>
        {data.news ? (
          <a className="btn" href="#/news/new">
            Add news post
          </a>
        ) : null}
      </PageHead>
      {emptyCatalogue || !data.news ? (
        <div className="stack" style={{ marginBottom: 16 }}>
          {emptyCatalogue ? (
            <Notice kind="warn">
              The catalogue is empty. The starting categories and products have not been loaded into this database; they come with the site’s database update,
              which the agency runs. You can also add them by hand: start with <a href="#/categories">Categories</a>.
            </Notice>
          ) : null}
          {!data.news ? (
            <Notice kind="warn">
              News isn’t set up in this database yet. The news tables and the posts from the old website come with the site’s database update, which the agency
              runs.
            </Notice>
          ) : null}
        </div>
      ) : null}
      <div className="grid-cards" style={{ marginBottom: 16 }}>
        <a className="stat" href="#/products">
          <span className="label">Published products</span>
          <strong>{data.products.published}</strong>
        </a>
        <a className="stat" href="#/products">
          <span className="label">Product drafts</span>
          <strong>{data.products.draft}</strong>
        </a>
        {data.news ? (
          <>
            <a className="stat" href="#/news">
              <span className="label">Published news</span>
              <strong>{data.news.published}</strong>
            </a>
            <a className="stat" href="#/news">
              <span className="label">News drafts</span>
              <strong>{data.news.draft}</strong>
            </a>
            <a className="stat" href="#/news">
              <span className="label">News not in all languages</span>
              <strong>{data.news.untranslated}</strong>
            </a>
          </>
        ) : null}
        <a className="stat" href="#/enquiries">
          <span className="label">New enquiries</span>
          <strong>{data.enquiries_new}</strong>
        </a>
        {isOwner ? (
          <a className="stat" href="#/subscribers">
            <span className="label">Newsletter subscribers</span>
            <strong>{data.subscribers}</strong>
          </a>
        ) : null}
      </div>

      <div className="grid-2">
        <section className="panel" aria-labelledby="pub-h">
          <div className="panel__head">
            <h2 id="pub-h">Publishing</h2>
            {p.active ? inSync ? <Badge kind="live">Up to date</Badge> : <Badge kind="outdated">Waiting</Badge> : <Badge kind="draft">Off here</Badge>}
          </div>
          <div className="stack">
            <p className="muted">
              Every product page and news page is written as a file when you save, publish or remove it, so it loads fast and search engines and link previews
              see it in full.
            </p>
            {!p.writable && p.active ? (
              <Notice kind="error">
                The server can’t write the site’s files, so pages can’t be published. The catalogue and the news still work, but shared links and search
                engines see an older version. Ask the hosting company to give PHP write access to the site folder.
              </Notice>
            ) : null}
            {catalogFailed ? (
              <Notice kind="error">
                The product and catalogue pages couldn’t be written at the last publish. Republish all pages to try again; if it keeps failing, tell the agency.
              </Notice>
            ) : null}
            {newsFailed ? (
              <Notice kind="error">
                The news pages couldn’t be written at the last publish. Republish all pages to try again; if it keeps failing, tell the agency.
              </Notice>
            ) : null}
            <dl className="kv">
              <dt>Site version</dt>
              <dd>{p.build ?? 'Development server (publishing off)'}</dd>
              <dt>Pages written for</dt>
              <dd>{p.published_build ?? '—'}</dd>
              <dt>Last published</dt>
              <dd>{formatDateTime(p.last_run)}</dd>
              <dt>Published files</dt>
              <dd>{p.files}</dd>
            </dl>
            <div className="row">
              <button type="button" className="btn" onClick={republish} disabled={busy || !p.active}>
                {busy ? 'Republishing…' : 'Republish all pages'}
              </button>
            </div>
          </div>
        </section>

        <section className="panel" aria-labelledby="srv-h">
          <div className="panel__head">
            <h2 id="srv-h">Server</h2>
          </div>
          {!data.server.gd ? <Notice kind="error">This server can’t process images (PHP’s GD extension is missing), so image uploads won’t work. Ask the hosting company to enable GD.</Notice> : null}
          <dl className="kv" style={{ marginTop: 10 }}>
            <dt>PHP</dt>
            <dd>{data.server.php}</dd>
            <dt>Image processing</dt>
            <dd>{data.server.gd ? (data.server.webp ? 'Yes (WebP)' : 'Yes (JPEG only)') : 'No'}</dd>
            <dt>Uploads folder</dt>
            <dd>{data.server.uploads_writable ? 'Writable' : 'Not writable'}</dd>
            <dt>Largest upload</dt>
            <dd>{formatBytes(data.server.upload_limit)}</dd>
            <dt>Machine translation</dt>
            <dd>{data.translator === 'deepl' ? 'DeepL' : data.translator === 'mock' ? 'Test mode' : 'Off'}</dd>
          </dl>
          {data.server.upload_limit > 0 && data.server.upload_limit < 25 * 1048576 ? (
            <Notice kind="warn">
              This server accepts uploads up to {formatBytes(data.server.upload_limit)}. Large PDF and Word files need a higher limit from the hosting company.
            </Notice>
          ) : null}
        </section>
      </div>

      <section className="panel" aria-labelledby="act-h" style={{ marginTop: 16 }}>
        <div className="panel__head">
          <h2 id="act-h">Recent activity</h2>
          <a href="#/activity">All activity</a>
        </div>
        {data.recent.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Who</th>
                  <th scope="col">What</th>
                </tr>
              </thead>
              <tbody>
                {data.recent.map((r, i) => (
                  <tr key={i}>
                    <td>{formatDateTime(r.at)}</td>
                    <td>{r.user ?? '—'}</td>
                    <td>
                      <ActivityText e={r} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Nothing yet.</p>
        )}
      </section>
    </>
  );
}
