// The news post editor: Details · Pictures · Attachments · Translations · Preview. Save keeps a draft; Publish puts
// the post on the website in all seven languages. Every write checks the post's revision (409 conflict when someone
// else changed it first). The editor's own writes join the line the Pictures and Attachments tabs send their changes
// through, so a save made while an upload runs waits for it instead of failing as a conflict with it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, get, post as postJson } from '../api';
import { ALL_LANGS, errorText, fieldErrors, formatDateTime, LANG_NAMES } from '../messages';
import { navigate, useLeaveWarning } from '../router';
import type { NewsPost } from '../types';
import { Badge, ConflictNotice, confirmDialog, ErrorNotice, Loading, Notice, PageHead, publishNote, TabPanel, Tabs, toast, TranslationDots, type TabItem } from '../ui';
import { TranslationsPanel, translationStates, type TrView } from '../editor/Translations';
import { Attachments } from '../news/Attachments';
import { Details } from '../news/Details';
import { Pictures, useMediaChanges } from '../news/Pictures';
import { Preview } from '../news/Preview';
import {
  emptyNewsDraft,
  NEWS_TRASH_BODY,
  NEWS_TRASH_BODY_DRAFT,
  newsTabOfError,
  toNewsBody,
  toNewsDraft,
  withRevision,
  withStates,
  type NewsDraft,
  type PostAnswer,
} from '../news/draft';

const TABS = [
  { id: 'details', label: 'Details' },
  { id: 'pictures', label: 'Pictures' },
  { id: 'attachments', label: 'Attachments' },
  { id: 'translations', label: 'Translations' },
  { id: 'preview', label: 'Preview' },
] as const;

/** Stands in for the post in the line of changes until there is one: nothing is sent for it. */
const UNSAVED = { id: 0, created_at: '', revision: 0 } as NewsPost;

export function NewsEditor({ id, tab }: { id: number | null; tab: string }) {
  const isNew = id === null;
  const [post, setPost] = useState<NewsPost | null>(null);
  const [draft, setDraft] = useState<NewsDraft | null>(null);
  const [baseline, setBaseline] = useState('');
  const [loadError, setLoadError] = useState<unknown>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);
  // The Pictures, Attachments and Translations tabs keep unsaved changes of their own (Details has the draft):
  // opening another tab, or leaving, loses them.
  const [picturesDirty, setPicturesDirty] = useState(false);
  const [attachmentsDirty, setAttachmentsDirty] = useState(false);
  const [trDirty, setTrDirty] = useState(false);
  // A new post has only Details until it is saved.
  const current = TABS.some((t) => t.id === tab) && (!isNew || tab === 'details') ? tab : 'details';
  const change = useMediaChanges(post ?? UNSAVED);
  /** The post as last rendered, to compare a tab's change with. */
  const latest = useRef(post);
  useEffect(() => {
    latest.current = post;
  });
  /** Counts the fetches of the post's translation states: only the newest one's answer is used. */
  const statesAsked = useRef(0);
  /** A tab to focus once it is open ("Go to Pictures" in the Insert picture dialog). */
  const focusTab = useRef<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      if (id === null) {
        const o = await get<{ default_source: string }>('news', { options: 1 });
        const d = emptyNewsDraft(o.default_source);
        setDraft(d);
        setBaseline(JSON.stringify(d));
        return;
      }
      const r = await get<{ post: NewsPost }>('news', { id });
      setPost(r.post);
      const d = toNewsDraft(r.post);
      setDraft(d);
      setBaseline(JSON.stringify(d));
      setErrors({});
      setConflict(false);
    } catch (e) {
      setLoadError(e);
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  /**
   * Fetch the post again for what a change elsewhere altered: the translation states and own versions, the languages
   * whose text shows each picture, the attachments' translated labels. The draft, the revision and the rest stay.
   */
  const refreshStates = useCallback(async () => {
    if (id === null) return;
    const n = ++statesAsked.current;
    try {
      const r = await get<{ post: NewsPost }>('news', { id });
      if (n !== statesAsked.current) return;
      // A copy older than the post on screen (a save answered meanwhile) has nothing newer to give.
      setPost((p) => (p && r.post.revision >= p.revision ? withStates(p, r.post) : p));
    } catch {
      // The states stay as they are until the post loads again.
    }
  }, [id]);

  /** A change the Pictures or Attachments tab stored: the new list, the cover, the revision. */
  const onMedia = useCallback(
    (patch: Partial<NewsPost>) => {
      const was = latest.current;
      setPost((p) => (p ? { ...p, ...patch } : p));
      if (!was) return;
      latest.current = { ...was, ...patch };
      // The cover's description is translated too: a new cover, or a new description, changes the translation states.
      if (('cover_image_id' in patch && patch.cover_image_id !== was.cover_image_id) || ('cover_alt' in patch && patch.cover_alt !== was.cover_alt)) {
        void refreshStates();
      }
    },
    [refreshStates],
  );

  /** A translation was stored: the dots in the header follow at once, the rest with a fresh copy of the post. */
  const onTrSaved = useCallback(
    (view: TrView) => {
      setPost((p) => {
        if (!p || view.id !== p.id || view.source !== p.source_lang) return p;
        const labels = new Map((view.attachments ?? []).map((a) => [a.id, a.label_i18n]));
        return {
          ...p,
          translations: translationStates(view),
          own: view.own ?? p.own,
          attachments: p.attachments.map((a) => (labels.has(a.id) ? { ...a, label_i18n: labels.get(a.id)! } : a)),
        };
      });
      void refreshStates();
    },
    [refreshStates],
  );

  const detailsDirty = draft !== null && JSON.stringify(draft) !== baseline;
  useLeaveWarning(detailsDirty || picturesDirty || attachmentsDirty || trDirty);
  const set = useCallback((patch: Partial<NewsDraft>) => setDraft((d) => (d ? { ...d, ...patch } : d)), []);

  useEffect(() => {
    if (focusTab.current !== current) return;
    focusTab.current = null;
    document.getElementById(`news-tab-${current}`)?.focus();
  }, [current]);

  const tabDirty: Record<string, boolean> = { pictures: picturesDirty, attachments: attachmentsDirty, translations: trDirty };
  function clearTabDirty(t: string) {
    if (t === 'pictures') setPicturesDirty(false);
    if (t === 'attachments') setAttachmentsDirty(false);
    if (t === 'translations') setTrDirty(false);
  }

  /** Open another tab. Leaving a tab with unsaved changes of its own asks first: they are lost when it closes. */
  async function go(t: string) {
    if (t === current) return;
    if (tabDirty[current]) {
      const ok = await confirmDialog({
        title: 'Discard the unsaved changes on this tab?',
        body: <p>What you typed in Details stays; only this tab’s unsaved changes are lost.</p>,
        confirm: 'Discard changes',
        danger: true,
      });
      if (!ok) return;
      clearTabDirty(current);
    }
    navigate(`/news/${id ?? 'new'}${t === 'details' ? '' : `/${t}`}`, { force: true });
  }

  function showErrors(e: unknown) {
    const f = fieldErrors(e, 'news');
    setErrors(f);
    if (e instanceof ApiError && e.code === 'conflict') setConflict(true);
    const first = Object.keys(f)[0];
    // The tab that shows the first error opens, unless that would drop unsaved changes on this one.
    if (first && newsTabOfError(first) !== current && !tabDirty[current]) void go(newsTabOfError(first));
    toast(errorText(e, 'news'), 'error');
  }

  /** Save the original. Returns the post as stored, or null when it wasn't saved. */
  async function save(): Promise<NewsPost | null> {
    if (!draft) return null;
    const sent = draft;
    setBusy(true);
    setErrors({});
    try {
      if (id === null) {
        const r = await postJson<PostAnswer>('news', { action: 'create', ...toNewsBody(sent) });
        setBaseline(JSON.stringify(sent));
        toast('Saved as a draft. Add pictures and attachments, then publish.');
        navigate(`/news/${r.id}`, { replace: true, force: true });
        return r.post;
      }
      const r = await change((revision) => postJson<PostAnswer>('news', { action: 'save', id, revision, ...toNewsBody(sent) }).then(withRevision));
      publishNote(r.publish);
      setPost(r.post);
      const d = toNewsDraft(r.post);
      // Typing that went on while the save was under way stays, as unsaved changes.
      setDraft((now) => (now === sent ? d : now));
      setBaseline(JSON.stringify(d));
      toast(r.post.status === 'published' && !r.post.trashed ? 'Saved. The live pages are updated.' : 'Saved.');
      return r.post;
    } catch (e) {
      showErrors(e);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(action: 'publish' | 'unpublish') {
    if (!post) return;
    // Publishing puts the text on the website, so unsaved changes to it are saved first.
    if (action === 'publish' && detailsDirty && !(await save())) return;
    setBusy(true);
    try {
      const r = await change((revision) => postJson<PostAnswer>('news', { action, id: post.id, revision }).then(withRevision));
      publishNote(r.publish);
      setPost(r.post);
      toast(action === 'publish' ? `Published. Live at ${r.post.url}` : 'Unpublished. It is a draft again and no longer on the website.');
    } catch (e) {
      showErrors(e);
    } finally {
      setBusy(false);
    }
  }

  async function trash() {
    if (!post) return;
    const onSite = post.status === 'published' && !post.trashed;
    const ok = await confirmDialog({
      title: `Move “${post.title}” to the Trash?`,
      body: <p>{onSite ? NEWS_TRASH_BODY : NEWS_TRASH_BODY_DRAFT}</p>,
      confirm: 'Move to Trash',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await change((revision) => postJson<PostAnswer>('news', { action: 'trash', id: post.id, revision }).then(withRevision));
      publishNote(r.publish);
      setBaseline(JSON.stringify(draft));
      setPicturesDirty(false);
      setAttachmentsDirty(false);
      setTrDirty(false);
      toast(`“${post.title}” moved to the Trash.`);
      navigate('/news', { replace: true, force: true });
    } catch (e) {
      showErrors(e);
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    if (!post) return;
    setBusy(true);
    try {
      const r = await change((revision) => postJson<PostAnswer>('news', { action: 'restore', id: post.id, revision }).then(withRevision));
      publishNote(r.publish);
      setPost(r.post);
      toast('Restored.');
    } catch (e) {
      showErrors(e);
    } finally {
      setBusy(false);
    }
  }

  /** The original language changed (the Details tab had no unsaved changes): the post and its original as stored now. */
  function sourceChanged(p: NewsPost) {
    setPost(p);
    const d = toNewsDraft(p);
    setDraft(d);
    setBaseline(JSON.stringify(d));
    setErrors({});
  }

  if (loadError) {
    return (
      <>
        <PageHead title={isNew ? 'Add news post' : 'News post'} kicker={<a href="#/news">← News</a>} />
        <ErrorNotice error={loadError} context="news" />
      </>
    );
  }
  if (!draft || (!isNew && !post)) return <Loading />;

  const live = post !== null && post.status === 'published' && !post.trashed;
  const source = post?.source_lang ?? draft.source_lang;
  const tabs: TabItem[] = TABS.map((t) => {
    const disabled = isNew && t.id !== 'details';
    const count = !post ? null : t.id === 'pictures' ? post.images.length : t.id === 'attachments' ? post.attachments.length : null;
    return {
      id: t.id,
      label:
        count === null ? (
          t.label
        ) : (
          <>
            {t.label} <span className="mono">{count}</span>
          </>
        ),
      disabled,
      title: disabled ? 'Save the post first' : undefined,
    };
  });

  return (
    <>
      <PageHead title={post ? post.title : 'Add news post'} titleLang={post?.source_lang} kicker={<a href="#/news">← News</a>}>
        {/* A post whose address became a page of the site has no page of its own: the link would open that page. */}
        {post && live && !post.slug_reserved ? (
          <a className="btn" href={post.url} target="_blank" rel="noopener">
            View on the website
          </a>
        ) : null}
      </PageHead>

      {post?.trashed ? (
        <Notice kind="warn">
          This post is in the Trash and not on the website.{' '}
          <button type="button" className="btn btn--sm" onClick={() => void restore()} disabled={busy}>
            Restore it
          </button>
        </Notice>
      ) : null}
      {conflict ? (
        <ConflictNotice
          what="post"
          onLoad={() => {
            setBaseline(JSON.stringify(draft));
            void load();
          }}
        />
      ) : null}

      <div className="editor-status" style={{ margin: '4px 0 14px' }}>
        {!post ? (
          <Badge kind="draft">New</Badge>
        ) : post.trashed ? (
          <Badge kind="trash">In Trash</Badge>
        ) : live ? (
          <Badge kind="live">Live</Badge>
        ) : (
          <Badge kind="draft">Draft</Badge>
        )}
        <Badge kind="lang">Original: {LANG_NAMES[source] ?? source}</Badge>
        {(post ? post.official : draft.official) ? <Badge kind="official">Official</Badge> : null}
        {post ? <TranslationDots states={post.translations} langs={ALL_LANGS} source={post.source_lang} /> : null}
        {post ? <span className="muted">· Last saved {formatDateTime(post.updated_at)}</span> : null}
      </div>

      <Tabs idBase="news" label="Post sections" items={tabs} current={current} onSelect={(t) => void go(t)} />

      <TabPanel idBase="news" current={current}>
        {current === 'details' ? (
          <Details
            draft={draft}
            set={set}
            errors={errors}
            post={post}
            dirty={detailsDirty}
            slugTouched={slugTouched}
            onSlugTouched={() => setSlugTouched(true)}
            onGoPictures={() => {
              focusTab.current = 'pictures';
              void go('pictures');
            }}
            onSourceChanged={sourceChanged}
            onConflict={() => setConflict(true)}
          />
        ) : null}
        {current === 'pictures' && post ? <Pictures post={post} onChange={onMedia} onDirty={setPicturesDirty} /> : null}
        {current === 'attachments' && post ? <Attachments post={post} onChange={onMedia} onDirty={setAttachmentsDirty} /> : null}
        {current === 'translations' && post ? (
          <>
            {detailsDirty ? (
              <Notice kind="warn">You have unsaved changes to the original. Save them first: translations are checked against the saved original.</Notice>
            ) : null}
            {/* A new original language is another set of translations: the panel starts afresh. */}
            <TranslationsPanel key={`${post.id}-${post.source_lang}`} kind="news" id={post.id} onDirty={setTrDirty} onSaved={onTrSaved} />
          </>
        ) : null}
        {current === 'preview' && post ? <Preview post={post} dirty={detailsDirty} /> : null}
      </TabPanel>

      {current === 'details' || !isNew ? (
        <div className="sticky-bar">
          <span className="muted">
            {detailsDirty || picturesDirty || attachmentsDirty || trDirty ? 'Unsaved changes' : isNew ? 'Not saved yet' : 'All changes saved'}
          </span>
          <div className="row">
            {post && !post.trashed ? (
              <button type="button" className="btn btn--danger" onClick={() => void trash()} disabled={busy}>
                Move to Trash
              </button>
            ) : null}
            {current === 'details' && (detailsDirty || isNew) ? (
              <button type="button" className="btn" onClick={() => void save()} disabled={busy || !detailsDirty}>
                {busy ? 'Saving…' : isNew ? 'Save draft' : 'Save'}
              </button>
            ) : null}
            {post && !post.trashed ? (
              live ? (
                <button type="button" className="btn" onClick={() => void setStatus('unpublish')} disabled={busy}>
                  Unpublish
                </button>
              ) : (
                <button type="button" className="btn btn--primary" onClick={() => void setStatus('publish')} disabled={busy}>
                  {detailsDirty ? 'Save and publish' : 'Publish'}
                </button>
              )
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
