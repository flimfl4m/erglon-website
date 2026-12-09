import { useEffect, useState } from 'react';
import { useI18n } from '../app/I18n';
import { useNav } from '../app/App';
import { useShell } from '../app/ShellContext';
import { localize } from '../lib/paths';
import { SITE } from '../content/site';
import { IconPhone } from './Icons';

/** Phones: a sticky bar with the two things people come for. Hidden while a form field has focus. */
export function ActionBar() {
  const { s, lang } = useI18n();
  const { match } = useNav();
  const shell = useShell();
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const onFocus = () => {
      const el = document.activeElement;
      setHidden(!!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    };
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', onFocus);
    return () => {
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', onFocus);
    };
  }, []);
  const onProduct = match.route.id === 'product';
  return (
    // A landmark of its own, so that nothing on the page sits outside one (it is not part of the page's content).
    <aside className="action-bar" aria-label={s.common.actions.getInTouch} data-hidden={hidden ? 'true' : 'false'}>
      <a
        className="btn btn--primary"
        href={onProduct ? '#quote' : localize('/contact-us/', lang)}
        onClick={(e) => {
          if (!onProduct && shell.openSupport()) e.preventDefault();
        }}
      >
        {s.common.actions.requestQuote}
      </a>
      <a className="btn btn--ghost" href={SITE.phoneHref}>
        <IconPhone width={18} height={18} />
        {s.common.actions.call}
      </a>
    </aside>
  );
}
