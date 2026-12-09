// The Pictures tab of a news post: add pictures, choose the cover and describe it, remove pictures. A picture shows
// in the text through a line ![description](image:<id>), which "Insert picture" on the Details tab writes.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { post as postJson, upload } from '../api';
import { errorText, fieldErrors, LANG_NAMES, message } from '../messages';
import type { NewsImage, NewsPost } from '../types';
import { Badge, confirmDialog, DatePlate, publishNote, TextField, toast } from '../ui';
import { DropZone, IMAGE_ACCEPT, imageProblem, UploadJobs, useUploadQueue } from '../editor/Uploader';

const MAX_PICTURES = 30;
const ALT_MAX = 300;

/** What every news-media.php answer carries: the post's new revision, and the republish result (null for a draft). */
export interface MediaAnswer {
  revision: number;
  publish: unknown;
}

interface PicturesAnswer extends MediaAnswer {
  images: NewsImage[];
  cover_image_id: number | null;
  cover_alt: string;
}

interface UploadAnswer extends PicturesAnswer {
  image: NewsImage | null;
}

/** The props of the Pictures and Attachments tabs. */
export interface MediaTabProps {
  post: NewsPost;
  /** Merge a change into the editor's post: the new list, the cover, the revision. */
  onChange: (patch: Partial<NewsPost>) => void;
  /** Whether the tab holds changes that aren't saved. */
  onDirty: (dirty: boolean) => void;
}

/** Send one change to news-media.php with the revision it must check. `send` may answer null when it sent nothing. */
export type MediaChange = <T extends MediaAnswer | null>(send: (revision: number) => Promise<T>) => Promise<T>;

/** Per post: the change being sent, which the next one waits for, and the newest revision an answer gave. */
const lines = new Map<string, { last: Promise<unknown>; revision: number }>();

/**
 * Changes to a post's pictures and attachments go one at a time, each with the newest revision: the editor's, or a
 * newer one the change before returned. Both tabs share the line, so a change made while an upload still runs waits
 * for it instead of failing as a conflict with itself.
 */
export function useMediaChanges(post: NewsPost): MediaChange {
  // A post id the database gave again after a permanent delete starts a line of its own.
  const key = `${post.id} ${post.created_at}`;
  const editor = useRef(post.revision);
  useEffect(() => {
    editor.current = post.revision;
  }, [post.revision]);
  return useCallback<MediaChange>(
    (send) => {
      const line = lines.get(key) ?? { last: Promise.resolve(), revision: 0 };
      lines.set(key, line);
      // Revisions only go up, so the newest one known is the one to send.
      const run = line.last
        .then(() => send(Math.max(line.revision, editor.current)))
        .then((r) => {
          if (r) line.revision = Math.max(line.revision, r.revision);
          return r;
        });
      line.last = run.catch(() => undefined);
      return run;
    },
    [key],
  );
}

/** Tell the editor whether this part of the screen has unsaved changes; once it is gone, it has none. */
export function useDirtyReport(dirty: boolean, onDirty: (dirty: boolean) => void): void {
  const report = useRef(onDirty);
  useEffect(() => {
    report.current = onDirty;
  });
  useEffect(() => {
    report.current(dirty);
  }, [dirty]);
  useEffect(() => {
    const latest = report;
    return () => latest.current(false);
  }, []);
}

const nameOf = (l: string) => LANG_NAMES[l] ?? l;

/** The languages whose text shows a picture: "Bulgarian (original), English". */
function langList(langs: readonly string[], source: string): string {
  return langs.map((l) => (l === source ? `${nameOf(l)} (original)` : nameOf(l))).join(', ');
}

/** The part of an answer the editor's post takes over. */
function picturesPatch(r: PicturesAnswer): Partial<NewsPost> {
  return { images: r.images, cover_image_id: r.cover_image_id, cover_alt: r.cover_alt, revision: r.revision };
}

export function Pictures({ post, onChange, onDirty }: MediaTabProps) {
  const { images } = post;
  const source = post.source_lang;
  const savedCover = post.cover_image_id;
  const savedAlt = post.cover_alt;
  const change = useMediaChanges(post);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const altInput = useRef<HTMLInputElement>(null);

  // The cover as chosen here, which "Save cover" sends.
  const [cover, setCover] = useState(savedCover);
  const [alt, setAlt] = useState(savedAlt);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  // When the saved cover changes (the first picture became the cover, the cover was removed), the choice here follows
  // it, unless it has changes of its own.
  const [seen, setSeen] = useState({ cover: savedCover, alt: savedAlt });
  if (seen.cover !== savedCover || seen.alt !== savedAlt) {
    setSeen({ cover: savedCover, alt: savedAlt });
    if (cover === seen.cover && (cover === null || alt === seen.alt)) {
      setCover(savedCover);
      setAlt(savedAlt);
    }
  }
  const known = (id: number | null) => id === null || images.some((i) => i.id === id);
  // A chosen picture that is gone leaves the saved cover chosen.
  const chosen = known(cover) ? cover : known(savedCover) ? savedCover : null;
  const dirty = chosen !== savedCover || (chosen !== null && alt !== savedAlt);
  useDirtyReport(dirty, onDirty);

  const queue = useUploadQueue<UploadAnswer>({
    check: (f) => (post.trashed ? message('trashed') : images.length >= MAX_PICTURES ? message('too_many_images', 'news') : imageProblem(f)),
    send: (file, onProgress) =>
      change((revision) => {
        const form = new FormData();
        form.append('action', 'upload_image');
        form.append('post_id', String(post.id));
        form.append('revision', String(revision));
        form.append('file', file, 'upload');
        return upload<UploadAnswer>('news-media', form, onProgress);
      }),
    onDone: (r) => {
      publishNote(r.publish);
      onChange(picturesPatch(r));
      const id = r.image?.id;
      // Only a post without a cover takes a new picture as its cover; the post's title describes it until then.
      toast(id === undefined ? 'Picture added.' : id === r.cover_image_id ? `Picture ${id} added as the cover. Check its description below.` : `Picture ${id} added.`);
    },
    context: 'news',
  });

  /** A description belongs to its picture: another picture starts with none, the saved cover gets its own back. */
  function choose(id: number | null) {
    setCover(id);
    if (id !== null) setAlt(id === savedCover ? savedAlt : '');
    setErrors({});
  }

  async function saveCover(e: FormEvent) {
    e.preventDefault();
    if (!dirty || saving) return;
    const text = alt.trim();
    if (chosen !== null && (!text || [...text].length > ALT_MAX)) {
      setErrors({ cover_alt: text ? message('too_long') : 'Describe the picture for people who can’t see it.' });
      altInput.current?.focus();
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const r = await change((revision) =>
        postJson<PicturesAnswer>('news-media', { action: 'set_cover', post_id: post.id, revision, cover: chosen, cover_alt: chosen === null ? '' : text }),
      );
      publishNote(r.publish);
      setCover(r.cover_image_id);
      setAlt(r.cover_alt);
      onChange(picturesPatch(r));
      toast(r.cover_image_id === null ? 'Saved. The post has no cover: the website shows its date instead.' : 'Cover saved.');
    } catch (err) {
      const f = fieldErrors(err, 'news');
      // Only a picture removed in another window gives this.
      if (f.cover) f.cover = 'That picture is no longer one of this post’s pictures. Choose another.';
      setErrors(f);
      toast(errorText(err, 'news'), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function remove(img: NewsImage) {
    const ok = await confirmDialog({
      title: `Remove picture ${img.id}?`,
      body: (
        <>
          <p>{img.used_in.length ? `It is used in the text in: ${langList(img.used_in, source)}. Those places will show nothing.` : 'It is removed from the post.'}</p>
          {img.id === savedCover ? <p>It is the cover: the post will show its date instead.</p> : null}
        </>
      ),
      confirm: 'Remove picture',
      danger: true,
    });
    if (!ok) return;
    const wasChosen = cover === img.id;
    try {
      const r = await change((revision) => postJson<PicturesAnswer>('news-media', { action: 'delete_image', id: img.id, post_id: post.id, revision }));
      publishNote(r.publish);
      if (wasChosen) {
        setCover(r.cover_image_id);
        setAlt(r.cover_alt);
      }
      onChange(picturesPatch(r));
      toast(`Picture ${img.id} removed.`);
      // Its card is gone: the list's heading keeps the place, and reads the new count.
      listHeading.current?.focus();
    } catch (err) {
      toast(errorText(err, 'news'), 'error');
    }
  }

  // The saved cover without a description: the post can't be published until it has one.
  const altMissing = chosen !== null && chosen === savedCover && alt === savedAlt && !savedAlt.trim();
  const group = `news-cover-${post.id}`;

  return (
    <div className="stack">
      <section className="panel stack" aria-labelledby="news-pics-add">
        <h2 id="news-pics-add">Add pictures</h2>
        <DropZone accept={IMAGE_ACCEPT} multiple onFiles={queue.add} buttonLabel="Choose pictures">
          <p>Drop JPEG, PNG or WebP pictures here, up to 8 MB each.</p>
          <p className="muted">The website makes three sizes of each picture and removes camera data (such as location) from it. Up to 30 pictures per post.</p>
        </DropZone>
        <UploadJobs jobs={queue.jobs} onClear={queue.clear} />
      </section>

      {images.length ? (
        <section className="panel" aria-labelledby="news-pics-cover">
          <form className="stack" onSubmit={saveCover} noValidate>
            <fieldset className="fieldset stack">
              <legend>
                <h2 id="news-pics-cover">Cover picture</h2>
              </legend>
              <div className="pic-grid">
                <label className="pic-choice">
                  <input type="radio" name={group} checked={chosen === null} onChange={() => choose(null)} />
                  <DatePlate date={post.post_date} />
                  <span className="pic-choice__text">No cover (the website shows the date instead)</span>
                </label>
                {images.map((img) => (
                  <label key={img.id} className="pic-choice">
                    <input type="radio" name={group} checked={chosen === img.id} onChange={() => choose(img.id)} />
                    <img src={img.src} alt="" loading="lazy" decoding="async" />
                    <span className="pic-choice__text">
                      Picture {img.id}
                      <span className="mono">
                        {img.width} × {img.height}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              {errors.cover ? <p className="field__error">{errors.cover}</p> : null}
            </fieldset>
            {chosen !== null ? (
              <TextField
                label="Cover description (alt text)"
                value={alt}
                onChange={setAlt}
                required
                max={ALT_MAX}
                lang={source}
                hint={`Written in ${nameOf(source)}. Translate it in the Translations tab.`}
                error={errors.cover_alt ?? (altMissing ? 'Describe the cover for people who can’t see it. The post can’t be published without a description.' : undefined)}
                inputRef={altInput}
              />
            ) : null}
            <div className="row">
              {/* Unavailable rather than disabled: after a save the focus stays on it. */}
              <button type="submit" className="btn btn--primary" aria-disabled={!dirty || saving || undefined}>
                {saving ? 'Saving…' : 'Save cover'}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <section className="panel stack" aria-labelledby="news-pics-list">
        <h2 id="news-pics-list" ref={listHeading} tabIndex={-1}>
          Pictures ({images.length})
        </h2>
        {images.length ? (
          <ul className="pic-grid">
            {images.map((img) => (
              <li key={img.id} className={img.id === savedCover ? 'pic-card is-cover' : 'pic-card'}>
                <img src={img.src} alt="" loading="lazy" decoding="async" />
                <div className="row row--between">
                  <strong>Picture {img.id}</strong>
                  <span className="mono">
                    {img.width} × {img.height}
                  </span>
                </div>
                <code>image:{img.id}</code>
                {img.id === savedCover || img.origin === 'seed' ? (
                  <div className="badges">
                    {img.id === savedCover ? <Badge kind="cover">Cover</Badge> : null}
                    {img.origin === 'seed' ? <Badge kind="draft">From the old website</Badge> : null}
                  </div>
                ) : null}
                <p className="muted">{img.used_in.length ? `In the text: ${langList(img.used_in, source)}` : 'Not used in the text'}</p>
                <button type="button" className="btn btn--sm btn--danger" aria-label={`Remove picture ${img.id}`} onClick={() => void remove(img)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">
            No pictures yet. Add the cover and the pictures for the text here; put them into the text with “Insert picture” on the Details tab.
          </p>
        )}
      </section>
    </div>
  );
}
