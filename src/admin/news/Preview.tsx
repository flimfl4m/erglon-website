// The Preview tab of a news post: its page in each of the seven languages, as the website shows it. PHP renders the
// page for the preview as it does for the website (date, note, cover, text, attachments), so the two can't differ.
// No iframe: the admin's CSP has frame-src 'none'.
import { useEffect, useState } from 'react';
import { get } from '../api';
import { ALL_LANGS, LANG_NAMES } from '../messages';
import type { NewsPost, PostPreviewPage } from '../types';
import { ErrorNotice, Loading, Notice, TabPanel, Tabs, useLoad, type TabItem } from '../ui';

/** GET news?preview=<id>&lang=<lang>: the page with its four HTML blocks, its address, and whether the post is live. */
interface PreviewAnswer {
  page: PostPreviewPage;
  url: string;
  public: boolean;
}

const nameOf = (l: string) => LANG_NAMES[l] ?? l;

/** What the page in this language shows, in a sentence. */
function summary(page: PostPreviewPage): string {
  const name = nameOf(page.lang);
  const text =
    page.lang === page.sourceLang
      ? 'The original.'
      : page.translated
        ? `${name} page: its own ${name} version.`
        : `${name} page: shows the ${nameOf(page.sourceLang)} original with a note, because there is no ${name} version yet (the title and the text must be translated).`;
  return page.machine ? `${text} It includes machine translation that nobody has checked yet.` : text;
}

/**
 * A link in the page would take the admin away to the website: it opens in a new tab instead. Email and phone links
 * don't leave the admin, so they work as usual.
 */
function openApart(e: MouseEvent): void {
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (!(a instanceof HTMLAnchorElement) || !(e.currentTarget instanceof Node) || !e.currentTarget.contains(a)) return;
  if (a.protocol === 'mailto:' || a.protocol === 'tel:') return;
  e.preventDefault();
  if (a.protocol === 'https:' || a.protocol === 'http:') window.open(a.href, '_blank', 'noopener,noreferrer');
}

/** The page on paper: the date and title, then PHP's blocks (escaped HTML with a fixed set of tags) as they are. */
function PostPage({ page }: { page: PostPreviewPage }) {
  const [article, setArticle] = useState<HTMLDivElement | null>(null);
  // Listened for on the element, not with an onClick prop: the article isn't a control, only the links in it are.
  useEffect(() => {
    if (!article) return;
    article.addEventListener('click', openApart);
    return () => article.removeEventListener('click', openApart);
  }, [article]);

  return (
    <div className="post-preview" lang={page.lang} ref={setArticle}>
      <p className="post-preview__date">
        <time dateTime={page.date}>{page.dateText}</time>
      </p>
      <h2 className="post-preview__title" lang={page.textLang}>
        {page.title}
      </h2>
      {page.noteHtml ? <div dangerouslySetInnerHTML={{ __html: page.noteHtml }} /> : null}
      {/* The cover and the text are in the text's language, as in the website's <article lang>. */}
      {page.coverHtml ? <div className="post-preview__cover" lang={page.textLang} dangerouslySetInnerHTML={{ __html: page.coverHtml }} /> : null}
      <div lang={page.textLang} dangerouslySetInnerHTML={{ __html: page.bodyHtml }} />
      {page.filesHtml ? <div dangerouslySetInnerHTML={{ __html: page.filesHtml }} /> : null}
    </div>
  );
}

/**
 * The page in one language, loaded when this mounts. The parent keys it by post, language and revision, so it never
 * shows the page of another language, or an error from it, while the next one loads.
 */
function LangPage({ id, lang, reserved }: { id: number; lang: string; reserved: boolean }) {
  const { data, error, loading, reload } = useLoad(() => get<PreviewAnswer>('news', { preview: id, lang }), [id, lang]);

  if (loading) return <Loading label="Loading the preview…" />;
  if (error) {
    return (
      <>
        <ErrorNotice error={error} context="news" />
        <div>
          <button type="button" className="btn" onClick={reload}>
            Try again
          </button>
        </div>
      </>
    );
  }
  if (!data) return null;
  return (
    <>
      <div className="row row--between">
        <p>{summary(data.page)}</p>
        {/* A post whose address became a page of the site has no page of its own: the link would open that page. */}
        {data.public && !reserved ? (
          <a href={data.url} target="_blank" rel="noopener">
            Open this page on the website
          </a>
        ) : null}
      </div>
      <PostPage page={data.page} />
    </>
  );
}

/**
 * The saved post as the website shows it in each language. It loads when it opens and again when the language or the
 * post's revision changes (a save, a publish), so the editor renders it only while its tab is open.
 */
export function Preview({ post, dirty }: { post: NewsPost; dirty: boolean }) {
  const [lang, setLang] = useState<string>(() => ((ALL_LANGS as readonly string[]).includes(post.source_lang) ? post.source_lang : 'en'));

  const tabs: TabItem[] = ALL_LANGS.map((l) => ({
    id: l,
    label:
      l === post.source_lang ? (
        <>
          {nameOf(l)} <span className="muted">original</span>
        </>
      ) : (
        nameOf(l)
      ),
  }));

  return (
    <div className="stack">
      {dirty ? <Notice kind="warn">The preview shows the last saved version. Save to see your changes.</Notice> : null}
      {post.trashed ? (
        <Notice kind="warn">In the Trash: not on the website.</Notice>
      ) : post.status === 'draft' ? (
        <Notice>Draft: not on the website. This is how the post will look once published.</Notice>
      ) : post.slug_reserved ? (
        <Notice kind="warn">Not on the website: its address is now used by a page of the site. Choose another address on the Details tab.</Notice>
      ) : null}

      <Tabs idBase="preview-lang" label="Preview language" items={tabs} current={lang} onSelect={setLang} />
      <TabPanel idBase="preview-lang" current={lang} className="stack">
        <LangPage key={`${post.id}-${lang}-${post.revision}`} id={post.id} lang={lang} reserved={post.slug_reserved} />
      </TabPanel>
    </div>
  );
}
