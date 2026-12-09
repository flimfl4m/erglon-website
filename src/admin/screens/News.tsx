// The news list: search, status, original language and translation filters, the seven languages of each post with
// its original marked, row actions, and the Trash. Newest first, as on the website.
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, get, post } from '../api';
import { ALL_LANGS, errorText, formatDate, formatDateTime, LANG_NAMES } from '../messages';
import { NEWS_TRASH_BODY, NEWS_TRASH_BODY_DRAFT } from '../news/draft';
import { useSession } from '../session';
import type { NewsRow } from '../types';
import { Badge, confirmDialog, DatePlate, ErrorNotice, Field, Loading, PageHead, Pager, publishNote, SelectField, TextField, toast, TranslationDots, useLoad } from '../ui';

interface ListAnswer {
  items: NewsRow[];
  total: number;
  page: number;
  per: number;
  counts: { published: number; draft: number; trash: number };
  /** The translations filter looked at the newest 2000 posts only. */
  capped: boolean;
}

/** What news.php answers to a row action. post is null after a permanent delete. */
interface ActionAnswer {
  post: { url: string } | null;
  publish: unknown;
}

type Status = 'all' | 'published' | 'draft';
type Action = 'publish' | 'unpublish' | 'trash' | 'restore' | 'delete';

const PER = 50;
const STATUS_OPTIONS: { value: Status; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'published', label: 'Published' },
  { value: 'draft', label: 'Drafts' },
];
const LANG_OPTIONS: { value: string; label: string }[] = [{ value: '', label: 'Any' }, ...ALL_LANGS.map((l) => ({ value: l, label: LANG_NAMES[l] }))];
const DELETE_BODY = 'This can’t be undone. Pictures and attachments uploaded here are deleted too; files from the old website stay.';
const NOT_PUBLISHABLE = 'This post can’t be published yet: open it to see what is missing.';

export function NewsList({ trash }: { trash: boolean }) {
  const { user, isOwner } = useSession();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<Status>('all');
  const [lang, setLang] = useState('');
  // A translation state in a language: 'missing:en', 'outdated:de' (news.php's tr).
  const [tr, setTr] = useState('');
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState(0);
  // News and Trash are one screen with two lists: the other list starts at its first page. The filters stay.
  const [shown, setShown] = useState(trash);
  if (shown !== trash) {
    setShown(trash);
    setPage(1);
  }
  // Signing in again gives a new user object: a list that failed to load while signed out loads again, filters kept.
  const list = useLoad(
    () => get<ListAnswer>('news', { status: trash ? 'trash' : status, lang: lang || undefined, tr: tr || undefined, q: query || undefined, page, per: PER }),
    [trash, status, lang, tr, query, page, user],
  );

  // The search runs 300 ms after the typing stops (Enter runs it at once).
  useEffect(() => {
    const next = q.trim();
    if (next === query) return;
    const t = window.setTimeout(() => {
      setQuery(next);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [q, query]);

  // A page that has emptied (its last post moved away) gives way to the last page that still has posts.
  useEffect(() => {
    const d = list.data;
    if (d && d.items.length === 0 && d.page > 1 && d.total > 0) setPage(Math.ceil(d.total / d.per));
  }, [list.data]);

  function search(e: FormEvent) {
    e.preventDefault();
    const next = q.trim();
    if (next === query) return;
    setQuery(next);
    setPage(1);
  }

  async function act(p: NewsRow, action: Action) {
    if (action === 'trash') {
      const ok = await confirmDialog({
        title: `Move “${p.title}” to the Trash?`,
        body: <p>{p.status === 'published' ? NEWS_TRASH_BODY : NEWS_TRASH_BODY_DRAFT}</p>,
        confirm: 'Move to Trash',
        danger: true,
      });
      if (!ok) return;
    }
    if (action === 'delete') {
      const ok = await confirmDialog({ title: `Delete “${p.title}” permanently?`, body: <p>{DELETE_BODY}</p>, confirm: 'Delete permanently', danger: true });
      if (!ok) return;
    }
    setBusyId(p.id);
    try {
      const r = await post<ActionAnswer>('news', { action, id: p.id });
      publishNote(r.publish);
      toast(
        {
          publish: `Published. Live at ${r.post?.url ?? p.url}`,
          unpublish: 'Unpublished. It is a draft again and no longer on the website.',
          trash: `“${p.title}” moved to the Trash.`,
          restore: 'Restored.',
          delete: 'Deleted permanently.',
        }[action],
      );
      list.reload();
    } catch (e) {
      // A post missing what a published post needs (a text, a cover description): the editor shows which.
      toast(action === 'publish' && e instanceof ApiError && e.status === 422 ? NOT_PUBLISHABLE : errorText(e, 'news'), 'error');
    } finally {
      setBusyId(0);
    }
  }

  // Without the news tables nothing here can work, adding a post included: the message says why.
  const notReady = list.error instanceof ApiError && list.error.code === 'news_not_ready';
  const head = (
    <PageHead title={trash ? 'Trash' : 'News'} kicker={trash ? 'News' : undefined}>
      {!trash && !notReady ? (
        <a className="btn btn--primary" href="#/news/new">
          Add news post
        </a>
      ) : null}
    </PageHead>
  );
  if (notReady) {
    return (
      <>
        {head}
        <ErrorNotice error={list.error} context="news" />
      </>
    );
  }

  const counts = list.data?.counts;
  const rows = list.data?.items ?? [];
  const filtered = query !== '' || lang !== '' || tr !== '' || (!trash && status !== 'all');
  let empty: ReactNode;
  if (trash) {
    empty = counts?.trash && filtered ? 'No post matches these filters.' : 'The Trash is empty.';
  } else if (counts && counts.published + counts.draft + counts.trash === 0) {
    empty = (
      <div className="stack" style={{ justifyItems: 'center' }}>
        <p>No news posts yet. The posts from the old website come with the site’s database update (ask the agency if they are missing).</p>
        <a className="btn btn--primary" href="#/news/new">
          Add news post
        </a>
      </div>
    );
  } else if (filtered) {
    empty = 'No post matches these filters.';
  } else {
    empty = 'Every post is in the Trash.';
  }

  return (
    <>
      {head}

      <nav className="tabs" aria-label="News lists">
        <a className="tab" href="#/news" aria-current={!trash ? 'page' : undefined}>
          News {counts ? <span className="mono">{counts.published + counts.draft}</span> : null}
        </a>
        <a className="tab" href="#/news/trash" aria-current={trash ? 'page' : undefined}>
          Trash {counts ? <span className="mono">{counts.trash}</span> : null}
        </a>
      </nav>

      <form className="filters" role="search" onSubmit={search}>
        <TextField label="Search" type="search" value={q} onChange={setQ} hint="Title, address or a translated title" className="filters__search" />
        {!trash ? (
          <SelectField
            label="Status"
            value={status}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
            options={STATUS_OPTIONS}
          />
        ) : null}
        <SelectField
          label="Original language"
          value={lang}
          onChange={(v) => {
            setLang(v);
            setPage(1);
          }}
          options={LANG_OPTIONS}
        />
        <Field label="Translations">
          {({ id }) => (
            <select
              id={id}
              className="select"
              value={tr}
              onChange={(e) => {
                setTr(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Any</option>
              <optgroup label="Missing">
                {ALL_LANGS.map((l) => (
                  <option key={l} value={`missing:${l}`}>{`Missing in ${LANG_NAMES[l]}`}</option>
                ))}
              </optgroup>
              <optgroup label="Outdated">
                {ALL_LANGS.map((l) => (
                  <option key={l} value={`outdated:${l}`}>{`Outdated in ${LANG_NAMES[l]}`}</option>
                ))}
              </optgroup>
            </select>
          )}
        </Field>
      </form>

      {list.data?.capped ? <p className="field__hint" style={{ marginBottom: 10 }}>Only the newest 2000 posts were checked.</p> : null}
      <ErrorNotice error={list.error} context="news" />
      {list.loading && !list.data ? (
        <Loading />
      ) : rows.length === 0 ? (
        list.data ? <div className="panel empty">{empty}</div> : null
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">Picture</span>
                </th>
                <th scope="col">Post</th>
                <th scope="col">Date</th>
                <th scope="col">Original</th>
                <th scope="col">Status</th>
                <th scope="col">Translations</th>
                <th scope="col">{trash ? 'Trashed' : 'Updated'}</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const live = p.status === 'published' && !p.trashed;
                const busy = busyId === p.id;
                return (
                  <tr key={p.id}>
                    <td>{p.thumb ? <img className="thumb thumb--news" src={p.thumb} alt="" loading="lazy" /> : <DatePlate date={p.post_date} />}</td>
                    <td>
                      <a className="strong" href={`#/news/${p.id}`} lang={p.source_lang}>
                        {p.title}
                      </a>
                      <div className="badges" style={{ marginTop: 4 }}>
                        <span className="mono">/{p.slug}/</span>
                        {p.official ? <Badge kind="official">Official</Badge> : null}
                      </div>
                    </td>
                    <td className="nowrap">{formatDate(p.post_date)}</td>
                    <td>{LANG_NAMES[p.source_lang] ?? p.source_lang}</td>
                    <td>{p.trashed ? <Badge kind="trash">In Trash</Badge> : live ? <Badge kind="live">Live</Badge> : <Badge kind="draft">Draft</Badge>}</td>
                    <td>
                      <TranslationDots states={p.translations} langs={ALL_LANGS} source={p.source_lang} />
                    </td>
                    <td className="muted">{formatDateTime(trash ? p.deleted_at : p.updated_at)}</td>
                    <td>
                      <div className="actions">
                        {trash ? (
                          <>
                            <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void act(p, 'restore')} aria-label={`Restore ${p.title}`}>
                              Restore
                            </button>
                            {isOwner ? (
                              <button
                                type="button"
                                className="btn btn--sm btn--danger"
                                disabled={busy}
                                onClick={() => void act(p, 'delete')}
                                aria-label={`Delete permanently: ${p.title}`}
                              >
                                Delete permanently
                              </button>
                            ) : null}
                          </>
                        ) : (
                          <>
                            <a className="btn btn--sm" href={`#/news/${p.id}`} aria-label={`Edit ${p.title}`}>
                              Edit
                            </a>
                            <button
                              type="button"
                              className="btn btn--sm"
                              disabled={busy}
                              onClick={() => void act(p, live ? 'unpublish' : 'publish')}
                              aria-label={`${live ? 'Unpublish' : 'Publish'} ${p.title}`}
                            >
                              {live ? 'Unpublish' : 'Publish'}
                            </button>
                            {live ? (
                              <a className="btn btn--sm" href={p.url} target="_blank" rel="noopener" aria-label={`View ${p.title} on the website`}>
                                View
                              </a>
                            ) : null}
                            <button
                              type="button"
                              className="btn btn--sm btn--danger"
                              disabled={busy}
                              onClick={() => void act(p, 'trash')}
                              aria-label={`Move to Trash: ${p.title}`}
                            >
                              Move to Trash
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {list.data ? <Pager page={list.data.page} per={list.data.per} total={list.data.total} onPage={setPage} /> : null}
    </>
  );
}
