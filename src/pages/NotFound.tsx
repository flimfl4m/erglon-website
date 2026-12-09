import type { HeadCtx, PageProps } from '../lib/types';
import { useI18n } from '../app/I18n';
import { localize } from '../lib/paths';
import { Brackets } from '../components/Brackets';
import { IconArrow } from '../components/Icons';

export function head({ s }: HeadCtx) {
  return { title: s.seo.notFound.title, description: s.seo.notFound.description, noindex: true, alternates: [] };
}

export default function NotFound(_props: PageProps) {
  const { s, lang } = useI18n();
  const e = s.errors.notFound;
  return (
    <section className="not-found" aria-labelledby="nf-title">
      <div className="not-found__noise" aria-hidden="true" />
      <div className="container not-found__inner">
        <p className="eyebrow eyebrow--heat">{e.eyebrow}</p>
        <h1 id="nf-title" className="display-1" tabIndex={-1}>
          {e.title}
        </h1>
        <p className="lead">{e.text}</p>
        <div className="not-found__actions">
          <a className="btn btn--primary lock" href={localize('/', lang)}>
            {e.home}
            <IconArrow className="arrow" width={18} height={18} />
            <Brackets />
          </a>
          <a className="btn btn--ghost lock" href={localize('/products/', lang)}>
            {e.products}
            <Brackets />
          </a>
        </div>
      </div>
    </section>
  );
}
