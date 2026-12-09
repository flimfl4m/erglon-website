import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useI18n } from '../app/I18n';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function NewsletterForm() {
  const { s, lang } = useI18n();
  const id = useId().replace(/:/g, '');
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'done'>('idle');
  const started = useRef(0);
  useEffect(() => {
    started.current = Date.now();
  }, []);

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (status === 'sending') return;
    if (!EMAIL_RE.test(email.trim())) {
      setError(email.trim() ? s.forms.errors.invalid_email : s.forms.errors.required);
      document.getElementById(`${id}-email`)?.focus();
      return;
    }
    if (!consent) {
      setError(s.forms.errors.consent);
      document.getElementById(`${id}-consent`)?.focus();
      return;
    }
    setError('');
    setStatus('sending');
    const website = String(new FormData(e.currentTarget).get('website') ?? '');
    try {
      const r = await fetch('/api/newsletter.php', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ email: email.trim(), consent: '1', lang, website, _elapsed: Date.now() - started.current }),
      });
      const body = (await r.json().catch(() => ({}))) as { ok?: boolean; errors?: Record<string, string> };
      if (r.ok && body.ok) {
        setStatus('done');
        return;
      }
      const code = body.errors ? Object.values(body.errors)[0] : r.status === 429 ? 'rate_limited' : '';
      setError((s.forms.errors as Record<string, string>)[code] ?? s.forms.failure);
      setStatus('idle');
    } catch {
      setError(s.forms.failure);
      setStatus('idle');
    }
  };

  return (
    <div className="newsletter">
      <h2 id={`${id}-title`}>{s.common.newsletter.title}</h2>
      <p className="muted" style={{ marginBottom: 14, fontSize: '0.9375rem' }}>
        {s.common.newsletter.lead}
      </p>
      {status === 'done' ? (
        <p role="status" className="form__success" style={{ padding: 16 }}>
          {s.common.newsletter.done}
        </p>
      ) : (
        <form className="form needs-js" noValidate onSubmit={onSubmit} aria-labelledby={`${id}-title`}>
          <div className="newsletter__row">
            <label htmlFor={`${id}-email`} className="sr-only">
              {s.common.newsletter.email}
            </label>
            <input
              id={`${id}-email`}
              className="field__control"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder={s.common.newsletter.email}
              value={email}
              maxLength={190}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-err` : undefined}
              onChange={(e) => setEmail(e.target.value)}
            />
            <button type="submit" className="btn btn--primary btn--sm" aria-disabled={status === 'sending'}>
              {status === 'sending' ? s.common.newsletter.sending : s.common.newsletter.submit}
            </button>
          </div>
          <label className="check" htmlFor={`${id}-consent`}>
            <input id={`${id}-consent`} type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>{s.common.newsletter.consent}</span>
          </label>
          <div className="form__hp" aria-hidden="true">
            <label htmlFor={`${id}-website`}>{s.forms.fields.website}</label>
            <input id={`${id}-website`} name="website" type="text" tabIndex={-1} autoComplete="off" />
          </div>
          {error && (
            <p id={`${id}-err`} className="field__error" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
