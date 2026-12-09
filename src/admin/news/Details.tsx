// The Details tab of a news post: its original, in the post's original language. A language without its own version
// shows this text with a note. The text is Markdown in the news profile (src/lib/markdown.ts), previewed beside it as
// the website shows it; "Insert picture" adds one of the post's pictures to it.
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { newsExcerpt, newsMarkdownToHtml, type NewsImg } from '../../lib/markdown';
import { makeSlug, SLUG_MAX } from '../../lib/slug';
import { ALL_LANGS, LANG_NAMES } from '../messages';
import type { NewsImage, NewsPost } from '../types';
import { Check, Notice, SelectField, TextArea, TextField } from '../ui';
import { insertPicture, pictureRefs, type NewsDraft } from './draft';
import { InsertPicture } from './InsertPicture';
import { SourceDialog } from './SourceDialog';

export const NEWS_MD_CHEATSHEET =
  'Blank line: new paragraph · Enter: line break · ## Heading · ### Smaller heading · - Bullet · 1. Numbered · **bold** · *italic* · [link text](https://…) · ``` on its own line before and after: preformatted text · Pictures: Insert picture';

const NO_IMAGES: NewsImage[] = [];
const nameOf = (l: string) => LANG_NAMES[l] ?? l;

interface Props {
  draft: NewsDraft;
  set: (patch: Partial<NewsDraft>) => void;
  errors: Record<string, string>;
  /** The post as saved; null for a new post. */
  post: NewsPost | null;
  /** The draft differs from the saved post. */
  dirty: boolean;
  slugTouched: boolean;
  onSlugTouched: () => void;
  /** Open the Pictures tab. */
  onGoPictures: () => void;
  /** The original language changed: the post as stored now. */
  onSourceChanged: (post: NewsPost) => void;
  /** A change failed because someone else changed the post meanwhile. */
  onConflict: () => void;
}

/** A link in the preview would take the admin away: it opens in a new tab instead (email and phone links work as usual). */
function openApart(e: MouseEvent): void {
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (!(a instanceof HTMLAnchorElement) || a.protocol === 'mailto:' || a.protocol === 'tel:') return;
  e.preventDefault();
  if (a.protocol === 'https:' || a.protocol === 'http:') window.open(a.href, '_blank', 'noopener,noreferrer');
}

export function Details({ draft, set, errors, post, dirty, slugTouched, onSlugTouched, onGoPictures, onSourceChanged, onConflict }: Props) {
  const source = draft.source_lang;
  const [inserting, setInserting] = useState(false);
  const [changingSource, setChangingSource] = useState(false);
  // A new object each time, so two insertions that leave the caret at the same place both move it.
  const [caretTo, setCaretTo] = useState<{ at: number } | null>(null);
  const [preview, setPreview] = useState<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  /** The caret counts once the text has had focus; until then a picture goes at the end of the text. */
  const caretKnown = useRef(false);

  // The preview and the checks below follow the text a moment behind, so typing never waits for them.
  const body = useDeferredValue(draft.body_md);
  const images = post?.images ?? NO_IMAGES;
  const pictures = useMemo(() => {
    const out: Record<string, NewsImg> = {};
    for (const i of images) out[String(i.id)] = { path_base: i.path_base, ext: i.ext, widths: i.widths, width: i.width, height: i.height };
    return out;
  }, [images]);
  // newsMarkdownToHtml escapes everything except its own few tags, so this is safe to insert.
  const html = useMemo(() => newsMarkdownToHtml(body, { images: pictures, lang: source }), [body, pictures, source]);
  const unknown = useMemo(() => pictureRefs(body).filter((id) => !images.some((i) => i.id === id)), [body, images]);
  const autoExcerpt = useMemo(() => (draft.excerpt.trim() === '' && body.trim() !== '' ? newsExcerpt(body) : ''), [draft.excerpt, body]);

  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    const known = () => {
      caretKnown.current = true;
    };
    el.addEventListener('focus', known);
    return () => el.removeEventListener('focus', known);
  }, []);

  // After an insertion: back in the text with the caret after the new picture line. The dialog has closed by then and
  // given focus back to its button; a frame later the text shows its new value.
  useEffect(() => {
    if (!caretTo) return;
    const frame = requestAnimationFrame(() => {
      const el = textRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(caretTo.at, caretTo.at);
    });
    return () => cancelAnimationFrame(frame);
  }, [caretTo]);

  // Listened for on the element, not with an onClick prop: the preview isn't a control, only the links in it are.
  useEffect(() => {
    if (!preview) return;
    preview.addEventListener('click', openApart);
    return () => preview.removeEventListener('click', openApart);
  }, [preview]);

  function setTitle(title: string) {
    set(post === null && !slugTouched ? { title, slug: makeSlug(title) } : { title });
  }

  function insert(id: number, alt: string) {
    const el = textRef.current;
    const at = caretKnown.current && el ? el.selectionEnd : draft.body_md.length;
    const r = insertPicture(draft.body_md, at, id, alt);
    set({ body_md: r.md });
    setInserting(false);
    setCaretTo({ at: r.caret });
  }

  const slug = draft.slug || '…';

  return (
    <div className="stack">
      <section className="panel stack" aria-labelledby="news-d-basic">
        <h2 id="news-d-basic">Basics</h2>
        {/* Fields as tall as their content, so an input sits right under its label whatever the hint beside it. */}
        <div className="form-grid" style={{ alignItems: 'start' }}>
          {post ? (
            <div className="field">
              <span className="field__label">Original language</span>
              <div className="row">
                <span>{nameOf(post.source_lang)}</span>
                {/* A post in the Trash can't change; restoring it comes first. */}
                {!post.trashed ? (
                  <button type="button" className="btn btn--sm" aria-haspopup="dialog" onClick={() => setChangingSource(true)}>
                    {/* One run of text: the button spaces its children apart. */}
                    <span>
                      Change<span className="sr-only"> the original language</span>…
                    </span>
                  </button>
                ) : null}
              </div>
              <span className="field__hint">The language the post is written in. Translations are made from it.</span>
            </div>
          ) : (
            <SelectField
              label="Original language"
              value={draft.source_lang}
              onChange={(v) => set({ source_lang: v })}
              options={ALL_LANGS.map((l) => ({ value: l, label: nameOf(l) }))}
              required
              error={errors.source_lang}
              hint="The language the post is written in. Translations are made from it."
            />
          )}
          <TextField label="Title" value={draft.title} onChange={setTitle} required max={190} lang={source} error={errors.title} className="span-all" />
          <TextField
            label="Address"
            value={draft.slug}
            onChange={(v) => {
              onSlugTouched();
              set({ slug: v.toLowerCase().replace(/[^a-z0-9-]/g, '-') });
            }}
            required
            max={SLUG_MAX}
            autoComplete="off"
            error={errors.slug}
            hint={`/${slug}/ in English and /<language>/${slug}/ in the other languages. Lowercase letters, numbers and hyphens.`}
          />
          <TextField
            label="Date"
            type="date"
            value={draft.post_date}
            onChange={(v) => set({ post_date: v })}
            required
            error={errors.post_date}
            hint="Shown with the post. The news list is ordered by it, newest first."
          />
        </div>
        {post?.published_at && draft.slug !== post.slug ? (
          <Notice kind="warn">Changing the address of a published post: the old address keeps working and leads to the new one.</Notice>
        ) : null}
        {post?.slug_reserved && draft.slug === post.slug ? (
          <Notice kind="warn">This address is now used by a page of the site. Choose another before publishing.</Notice>
        ) : null}
        {post && post.old_slugs.length > 0 ? <p className="muted">Old addresses that lead here: {post.old_slugs.map((s) => `/${s}/`).join(', ')}</p> : null}
        <TextArea
          label="Excerpt"
          value={draft.excerpt}
          onChange={(v) => set({ excerpt: v })}
          max={220}
          rows={3}
          lang={source}
          error={errors.excerpt}
          hint={
            <>
              Optional. Shown on the news list and in link previews. Leave empty to use the start of the text.
              {autoExcerpt ? (
                <>
                  {' '}
                  Now: “<span lang={source}>{autoExcerpt}</span>”
                </>
              ) : null}
            </>
          }
        />
        <TextArea
          label="Description for search engines"
          value={draft.description}
          onChange={(v) => set({ description: v })}
          max={200}
          rows={2}
          lang={source}
          error={errors.description}
          hint="Optional. Leave empty to use the excerpt."
        />
        <Check
          label="Official notice (procurement or project announcement)"
          checked={draft.official}
          onChange={(v) => set({ official: v })}
          hint="Translations of an official notice are labelled “Unofficial translation, for information only”. The original and its documents stay the only authoritative version."
        />
      </section>

      {/* No aria-labelledby here: the section would take the name "Text", which belongs to the text field. */}
      <section className="panel stack">
        <div className="editor-toolbar">
          <h2>Text</h2>
          <button
            type="button"
            className="btn btn--sm"
            aria-haspopup="dialog"
            onClick={() => setInserting(true)}
            disabled={!post}
            title={post ? undefined : 'Save the post first, then add pictures in the Pictures tab.'}
          >
            Insert picture
          </button>
        </div>
        {unknown.map((id) => (
          <Notice kind="warn" key={id}>
            The text refers to picture {id}, which isn’t one of this post’s pictures: nothing shows there.
          </Notice>
        ))}
        {/* As above: stretched to the taller column, a field would spread its label away from its box. */}
        <div className="grid-2" style={{ alignItems: 'start' }}>
          <TextArea
            label="Text"
            value={draft.body_md}
            onChange={(v) => set({ body_md: v })}
            required
            max={60000}
            rows={18}
            code
            lang={source}
            error={errors.body_md}
            hint={NEWS_MD_CHEATSHEET}
            inputRef={textRef}
          />
          <div className="field">
            <span className="field__label" id="news-d-preview">
              Preview
            </span>
            {/* It scrolls on its own beside the text, so it can take keyboard focus to scroll. */}
            <div
              ref={setPreview}
              className="md-preview"
              lang={source}
              role="region"
              aria-labelledby="news-d-preview"
              tabIndex={0}
              style={{ maxHeight: 640, overflow: 'auto' }}
              dangerouslySetInnerHTML={{ __html: html || '<p style="color:#3a4658">Nothing yet.</p>' }}
            />
          </div>
        </div>
      </section>

      {post ? (
        <>
          <InsertPicture
            open={inserting}
            onClose={() => setInserting(false)}
            images={post.images}
            source={source}
            onInsert={insert}
            onGoPictures={() => {
              setInserting(false);
              onGoPictures();
            }}
          />
          <SourceDialog
            open={changingSource}
            onClose={() => setChangingSource(false)}
            post={post}
            dirty={dirty}
            onChanged={(p) => {
              setChangingSource(false);
              onSourceChanged(p);
            }}
            onConflict={onConflict}
          />
        </>
      ) : null}
    </div>
  );
}
