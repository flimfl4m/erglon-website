import { useI18n } from '../app/I18n';
import { SITE } from '../content/site';

/** Where a form needs JavaScript: without it, the phone and email instead (shown by .no-js-only). */
export function NoScriptContact() {
  const { s } = useI18n();
  return (
    <div className="no-js-only noscript-contact">
      <p>{s.common.noscript}</p>
      <p>
        <a href={SITE.phoneHref}>{SITE.phoneDisplay}</a> · <a href={`mailto:${SITE.email}`}>{SITE.email}</a>
      </p>
    </div>
  );
}
