import { useMemo } from 'react';
import type { HeadCtx, PageProps } from '../lib/types';
import { useI18n } from '../app/I18n';
import { breadcrumbLd } from '../app/head';
import { localize } from '../lib/paths';
import { markdownToHtml } from '../lib/markdown';
import terms from '../content/legal/terms';
import privacy from '../content/legal/privacy';

function docFor(rest: string) {
  return rest.startsWith('/privacy') ? privacy : terms;
}

export function head({ s, lang, path, rest }: HeadCtx) {
  const isPrivacy = rest.startsWith('/privacy');
  const t = isPrivacy ? s.seo.privacy : s.seo.terms;
  return {
    title: t.title,
    description: t.description,
    // English is the binding version: every language points its canonical at the English address.
    canonical: rest,
    jsonLd: [breadcrumbLd([{ name: s.common.nav.home, path: localize('/', lang) }, { name: isPrivacy ? s.legal.privacyTitle : s.legal.termsTitle, path }])],
  };
}

export default function Legal({ rest }: PageProps) {
  const { s } = useI18n();
  const doc = docFor(rest);
  const isPrivacy = rest.startsWith('/privacy');
  const title = isPrivacy ? s.legal.privacyTitle : s.legal.termsTitle;
  const sections = useMemo(() => doc.sections.map((sec) => ({ ...sec, html: markdownToHtml(sec.md) })), [doc]);
  return (
    <div className="legal surface-paper">
      <div className="container legal__grid">
        <header className="legal__head">
          <p className="eyebrow">{s.common.legalName}</p>
          <h1 className="display-2" tabIndex={-1} lang="en">
            {doc.title || title}
          </h1>
          <p className="legal__notice" role="note">
            {s.legal.notice}
          </p>
        </header>
        {sections.length > 3 && (
          <nav className="legal__toc" aria-labelledby="legal-toc">
            <h2 id="legal-toc" className="mono">
              {s.legal.contents}
            </h2>
            <ol lang="en">
              {sections.map((sec) => (
                <li key={sec.id}>
                  <a href={`#${sec.id}`}>{sec.heading}</a>
                </li>
              ))}
            </ol>
          </nav>
        )}
        <article className="legal__body prose prose--paper" lang="en">
          {doc.intro && <div dangerouslySetInnerHTML={{ __html: markdownToHtml(doc.intro) }} />}
          {sections.map((sec) => (
            <section key={sec.id} id={sec.id} aria-labelledby={`${sec.id}-h`}>
              <h2 id={`${sec.id}-h`}>{sec.heading}</h2>
              <div dangerouslySetInnerHTML={{ __html: sec.html }} />
            </section>
          ))}
        </article>
      </div>
    </div>
  );
}
