import type { HeadCtx, HeadData, HeadLink, PageProps, PostData } from '../lib/types';
import { LANGS, type Lang } from '../lib/langs';
import { useI18n } from '../app/I18n';
import { breadcrumbLd } from '../app/head';
import { fmt } from '../i18n';
import { absolute, localize } from '../lib/paths';
import { IconArrow } from '../components/Icons';

/** The languages this post has its own version in. App hands them to SuggestBar (useNav().langs). */
export function langs(data: PostData | null): readonly Lang[] {
  return data?.langs ?? [];
}

/**
 * The head PHP writes into a published post (Render::postHead). The client uses it after an in-app navigation and in
 * fallback mode; a published page keeps PHP's.
 */
export function head({ s, lang, path, data }: HeadCtx<PostData | null>): HeadData {
  // A first load the API couldn't answer: the page says so and offers a retry. Search engines shouldn't keep it.
  if (!data) return { title: s.seo.news.title, description: s.seo.news.description, noindex: true, alternates: [] };
  if (data.template) return { title: '', slot: true };
  const at = (l: Lang) => localize(`/${data.slug}/`, l);
  // A language without its own version shows the original, so its page points at the original's.
  const own = data.langs.includes(lang);
  const original = at(data.sourceLang);
  const canonical = own ? path : original;
  // hreflang links only among the versions, and only when there are two or more.
  const alternates: HeadLink[] =
    own && data.langs.length > 1
      ? [
          ...LANGS.filter((l) => data.langs.includes(l)).map((l) => ({ hreflang: l, href: at(l) })),
          { hreflang: 'x-default', href: at(data.langs.includes('en') ? 'en' : data.sourceLang) },
        ]
      : [];
  return {
    title: fmt(s.seo.post.title, { title: data.title }),
    description: data.description || undefined,
    canonical,
    alternates,
    ogType: 'article',
    ogImage: data.image ? absolute(data.image.og) : undefined,
    jsonLd: [
      breadcrumbLd([
        { name: s.common.nav.home, path: localize('/', lang) },
        { name: s.common.nav.news, path: localize('/news/', lang) },
        { name: data.title, path },
      ]),
      {
        '@context': 'https://schema.org',
        '@type': 'NewsArticle',
        // 110 characters, counted as PHP counts them (mb_substr).
        headline: [...data.title].slice(0, 110).join(''),
        datePublished: data.date,
        inLanguage: data.textLang,
        image: data.image ? [absolute(data.image.og)] : undefined,
        mainEntityOfPage: absolute(canonical),
        publisher: { '@id': 'https://erglon.com/#organization' },
        translationOfWork: data.translated
          ? { '@type': 'NewsArticle', '@id': absolute(original), url: absolute(original), inLanguage: data.sourceLang }
          : undefined,
      },
    ],
  };
}

export default function Post({ data }: PageProps<PostData | null>) {
  const { s, lang } = useI18n();
  const back = (
    <p className="post__back" lang={lang}>
      <a className="text-link" href={localize('/news/', lang)}>
        <IconArrow width={16} height={16} style={{ transform: 'scaleX(-1)' }} />
        {s.news.back}
      </a>
    </p>
  );
  if (!data) {
    // Only on a first load whose API call failed. In-app navigation loads the address in full instead (App.navigate).
    return (
      <article className="post" aria-labelledby="post-title">
        <header className="post__head grid-bg">
          <div className="container container--narrow">
            {back}
            <h1 id="post-title" className="display-2 post__title" tabIndex={-1}>
              {s.news.postUnavailable}
            </h1>
            <p className="post__retry">
              <button type="button" className="btn btn--primary" onClick={() => location.reload()}>
                {s.common.retry}
              </button>
            </p>
          </div>
        </header>
      </article>
    );
  }
  // PHP writes the date text and the four blocks (note, cover, body, files). A published page hydrates them as they
  // are, so nothing here formats a date or a size.
  return (
    <article className="post" lang={data.textLang} aria-labelledby="post-title">
      <header className="post__head grid-bg">
        <div className="container container--narrow">
          {back}
          <p className="mono post__date" lang={lang}>
            {s.news.published}{' '}
            <time dateTime={data.date}>{data.dateText}</time>
          </p>
          <h1 id="post-title" className="display-2 post__title" tabIndex={-1}>
            {data.title}
          </h1>
          <div data-post-note="" dangerouslySetInnerHTML={{ __html: data.noteHtml }} />
        </div>
      </header>
      <div className="container container--narrow post__body">
        <div className="post__cover" data-post-cover="" dangerouslySetInnerHTML={{ __html: data.coverHtml }} />
        <div className="prose post__prose" data-post-body="" dangerouslySetInnerHTML={{ __html: data.bodyHtml }} />
        <div data-post-files="" dangerouslySetInnerHTML={{ __html: data.filesHtml }} />
      </div>
    </article>
  );
}
