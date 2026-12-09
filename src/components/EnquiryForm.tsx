import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useI18n } from '../app/I18n';
import { fmt, type Strings } from '../i18n';
import { localize } from '../lib/paths';
import { Brackets } from './Brackets';
import { IconArrow } from './Icons';

export type FormKind = 'inquiry' | 'support' | 'contact' | 'quote' | 'docs' | 'ceo';

type FieldKind = 'text' | 'email' | 'tel' | 'textarea' | 'select' | 'checkboxes';

interface FieldDef {
  name: string;
  kind: FieldKind;
  label: string;
  required?: boolean;
  options?: { value: string; label: string }[];
  autoComplete?: string;
  placeholder?: string;
  minLength?: number;
  maxLength: number;
  half?: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+0-9 ()./-]{5,40}$/;

function options(map: Record<string, string>) {
  return Object.entries(map).map(([value, label]) => ({ value, label }));
}

function fieldsFor(kind: FormKind, s: Strings): FieldDef[] {
  const f = s.forms.fields;
  const p = s.forms.placeholders;
  const name: FieldDef = { name: 'name', kind: 'text', label: f.name, required: true, autoComplete: 'name', placeholder: p.name, minLength: 2, maxLength: 100, half: true };
  const email: FieldDef = { name: 'email', kind: 'email', label: f.email, required: true, autoComplete: 'email', placeholder: p.email, maxLength: 190, half: true };
  const emailPlain: FieldDef = { ...email, label: f.emailPlain };
  const phone: FieldDef = { name: 'phone', kind: 'tel', label: f.phone, autoComplete: 'tel', placeholder: p.phone, maxLength: 40, half: true };
  const company: FieldDef = { name: 'company', kind: 'text', label: f.company, required: true, autoComplete: 'organization', placeholder: p.company, maxLength: 190, half: true };
  switch (kind) {
    case 'inquiry':
      return [
        name,
        email,
        company,
        { name: 'topic', kind: 'select', label: f.topic, required: true, options: options(s.forms.topics), maxLength: 50, half: true },
        { name: 'message', kind: 'textarea', label: f.message, required: true, placeholder: p.message, minLength: 10, maxLength: 5000 },
      ];
    case 'support':
      return [
        name,
        email,
        { ...phone },
        { name: 'topic', kind: 'select', label: f.topic, options: options(s.forms.topics), maxLength: 50, half: true },
        { name: 'message', kind: 'textarea', label: f.requirements, maxLength: 5000 },
      ];
    case 'contact':
      return [
        { ...name, label: f.name },
        emailPlain,
        phone,
        { name: 'topic', kind: 'select', label: f.questionType, required: true, options: options(s.forms.questionTypes), maxLength: 50, half: true },
        { name: 'message', kind: 'textarea', label: f.messagePlain, required: true, minLength: 10, maxLength: 5000 },
      ];
    case 'quote':
      return [name, email, phone, { ...company, required: false }, { name: 'message', kind: 'textarea', label: f.message, required: true, placeholder: p.message, minLength: 10, maxLength: 5000 }];
    case 'docs':
      return [name, email, company, { name: 'country', kind: 'text', label: f.country, required: true, autoComplete: 'country-name', maxLength: 100, half: true }];
    case 'ceo':
      return [
        name,
        { ...company, required: false },
        emailPlain,
        phone,
        { name: 'interests', kind: 'checkboxes', label: f.interests, options: options(s.forms.interests), maxLength: 200 },
        { name: 'message', kind: 'textarea', label: f.note, maxLength: 5000 },
      ];
  }
}

type Values = Record<string, string | string[]>;
type Errors = Record<string, string>;

function validate(defs: FieldDef[], v: Values, consent: boolean): Errors {
  const e: Errors = {};
  for (const d of defs) {
    const raw = v[d.name];
    if (d.kind === 'checkboxes') continue;
    const val = typeof raw === 'string' ? raw.trim() : '';
    if (!val) {
      if (d.required) e[d.name] = 'required';
      continue;
    }
    if (d.kind === 'email' && (!EMAIL_RE.test(val) || /[\r\n]/.test(val))) e[d.name] = 'invalid_email';
    else if (d.kind === 'tel' && !PHONE_RE.test(val)) e[d.name] = 'invalid_phone';
    else if (d.kind === 'select' && !d.options?.some((o) => o.value === val)) e[d.name] = 'invalid_option';
    else if (d.minLength && val.length < d.minLength) e[d.name] = 'too_short';
    else if (val.length > d.maxLength) e[d.name] = 'too_long';
  }
  if (!consent) e.consent = 'consent';
  return e;
}

export interface EnquiryFormProps {
  kind: FormKind;
  /** Extra values sent with the form (product slug, document id). */
  extra?: Record<string, string>;
  presetTopic?: string;
  submitLabel?: string;
  idPrefix?: string;
  onDone?: () => void;
  compact?: boolean;
  /** Focus the first field once the form is there (a dialog whose form loads after it opens). */
  focusOnMount?: boolean;
}

export function EnquiryForm({ kind, extra, presetTopic, submitLabel, idPrefix, compact, focusOnMount }: EnquiryFormProps) {
  const { s, lang } = useI18n();
  const auto = useId().replace(/:/g, '');
  const prefix = idPrefix ?? `f${auto}`;
  const defs = fieldsFor(kind, s);
  const [values, setValues] = useState<Values>({});
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [tried, setTried] = useState(false);
  const [status, setStatus] = useState<'idle' | 'sending' | 'done' | 'failed'>('idle');
  const started = useRef(0);
  const formRef = useRef<HTMLFormElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    started.current = Date.now();
    if (focusOnMount) formRef.current?.querySelector<HTMLElement>('input, select, textarea')?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (presetTopic) setValues((v) => ({ ...v, topic: presetTopic }));
  }, [presetTopic]);

  useEffect(() => {
    if (status === 'done') doneRef.current?.focus();
  }, [status]);

  const set = (name: string, value: string | string[]) => {
    const next = { ...values, [name]: value };
    setValues(next);
    if (tried) setErrors(validate(defs, next, consent));
  };

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (status === 'sending') return;
    setTried(true);
    const errs = validate(defs, values, consent);
    setErrors(errs);
    if (Object.keys(errs).length) {
      const first = defs.find((d) => errs[d.name]);
      const id = first ? `${prefix}-${first.name}` : `${prefix}-consent`;
      document.getElementById(id)?.focus();
      return;
    }
    setStatus('sending');
    const fd = new FormData(ev.currentTarget);
    const payload: Record<string, unknown> = {
      form: kind,
      lang,
      page: location.pathname,
      consent: '1',
      website: String(fd.get('website') ?? ''),
      _elapsed: Date.now() - started.current,
      ...extra,
    };
    for (const d of defs) payload[d.name] = values[d.name] ?? (d.kind === 'checkboxes' ? [] : '');
    try {
      const r = await fetch('/api/enquiry.php', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'same-origin',
      });
      const body = (await r.json().catch(() => ({}))) as { ok?: boolean; errors?: Errors; error?: string };
      if (r.ok && body.ok) {
        setStatus('done');
        return;
      }
      if (r.status === 422 && body.errors) {
        setErrors(body.errors);
        setStatus('idle');
        if (body.errors._form) setStatus('failed');
        const first = Object.keys(body.errors)[0];
        document.getElementById(`${prefix}-${first}`)?.focus();
        return;
      }
      if (r.status === 429) {
        setErrors({ _form: 'rate_limited' });
        setStatus('failed');
        return;
      }
      setErrors({});
      setStatus('failed');
    } catch {
      setStatus('failed');
    }
  };

  const errText = (code?: string) => (code ? (s.forms.errors as Record<string, string>)[code] ?? s.forms.errors.required : '');

  if (status === 'done') {
    const nm = String(values.name ?? '').trim().split(/\s+/)[0] || '';
    return (
      <div className="form__success" role="status">
        <h3 ref={doneRef} tabIndex={-1}>
          {fmt(s.forms.success.title, { name: nm })}
        </h3>
        <p>{fmt(s.forms.success.text, { email: String(values.email ?? '') })}</p>
      </div>
    );
  }

  const rowFields: FieldDef[][] = [];
  for (const d of defs) {
    const last = rowFields[rowFields.length - 1];
    if (d.half && last && last.length === 1 && last[0].half) last.push(d);
    else rowFields.push([d]);
  }
  const privacyHref = localize('/privacy-policy/', lang);
  const formError = errors._form ? errText(errors._form) : status === 'failed' ? s.forms.failure : '';

  return (
    <form ref={formRef} className={`form${compact ? ' form--compact' : ''}`} noValidate onSubmit={onSubmit} aria-describedby={formError ? `${prefix}-alert` : undefined}>
      {formError && (
        <p id={`${prefix}-alert`} className="form__alert" role="alert">
          {formError}
        </p>
      )}
      {rowFields.map((row, i) => (
        <div key={i} className={`form__row${row.length === 2 ? ' form__row--2' : ''}`}>
          {row.map((d) => (
            <Field key={d.name} def={d} id={`${prefix}-${d.name}`} value={values[d.name]} error={errText(errors[d.name])} onChange={set} s={s} />
          ))}
        </div>
      ))}
      <div className="form__hp" aria-hidden="true">
        <label htmlFor={`${prefix}-website`}>{s.forms.fields.website}</label>
        <input id={`${prefix}-website`} name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>
      <div className={`field${errors.consent ? ' field--invalid' : ''}`}>
        <label className="check" htmlFor={`${prefix}-consent`}>
          <input
            id={`${prefix}-consent`}
            type="checkbox"
            checked={consent}
            aria-invalid={errors.consent ? true : undefined}
            aria-describedby={errors.consent ? `${prefix}-consent-err` : undefined}
            onChange={(e) => {
              setConsent(e.target.checked);
              if (tried) setErrors(validate(defs, values, e.target.checked));
            }}
          />
          <span>{s.forms.fields.consent}</span>
        </label>
        {errors.consent && (
          <p id={`${prefix}-consent-err`} className="field__error">
            {errText(errors.consent)}
          </p>
        )}
      </div>
      <div className="form__actions">
        <button type="submit" className="btn btn--primary lock" aria-disabled={status === 'sending'}>
          <span>{status === 'sending' ? s.forms.sending : (submitLabel ?? s.forms.submit[kind])}</span>
          <IconArrow className="arrow" width={18} height={18} />
          <Brackets />
        </button>
        <p className="form__note">
          {fmt(s.forms.privacy, { link: '\u0000' })
            .split('\u0000')
            .flatMap((part, i, arr) =>
              i < arr.length - 1
                ? [
                    <span key={`t${i}`}>{part}</span>,
                    <a key={`a${i}`} href={privacyHref}>
                      {s.forms.privacyLink}
                    </a>,
                  ]
                : [<span key={`t${i}`}>{part}</span>],
            )}
        </p>
      </div>
      <span className="sr-only" aria-live="polite">
        {status === 'sending' ? s.forms.sending : ''}
      </span>
    </form>
  );
}

function Field({
  def,
  id,
  value,
  error,
  onChange,
  s,
}: {
  def: FieldDef;
  id: string;
  value: string | string[] | undefined;
  error: string;
  onChange: (name: string, v: string | string[]) => void;
  s: Strings;
}) {
  const errId = `${id}-err`;
  const common = {
    id,
    name: def.name,
    className: 'field__control',
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? errId : undefined,
    'aria-required': def.required ? true : undefined,
  } as const;
  const label = (
    <span className="field__label">
      {def.label}
      {!def.required && def.kind !== 'checkboxes' && <span className="opt"> ({s.forms.fields.optional})</span>}
    </span>
  );
  if (def.kind === 'checkboxes') {
    const arr = Array.isArray(value) ? value : [];
    return (
      <fieldset className="fieldset field">
        <legend className="field__label">{def.label}</legend>
        {def.options?.map((o) => (
          <label key={o.value} className="check" htmlFor={`${id}-${o.value}`}>
            <input
              id={`${id}-${o.value}`}
              type="checkbox"
              name={`${def.name}[]`}
              value={o.value}
              checked={arr.includes(o.value)}
              onChange={(e) => onChange(def.name, e.target.checked ? [...arr, o.value] : arr.filter((x) => x !== o.value))}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </fieldset>
    );
  }
  const str = typeof value === 'string' ? value : '';
  return (
    <div className={`field${error ? ' field--invalid' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {def.kind === 'textarea' ? (
        <textarea {...common} value={str} rows={5} maxLength={def.maxLength} placeholder={def.placeholder} onChange={(e) => onChange(def.name, e.target.value)} />
      ) : def.kind === 'select' ? (
        <select {...common} value={str} onChange={(e) => onChange(def.name, e.target.value)}>
          <option value="">{s.forms.placeholders.select}</option>
          {def.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          {...common}
          type={def.kind}
          value={str}
          autoComplete={def.autoComplete}
          placeholder={def.placeholder}
          maxLength={def.maxLength}
          inputMode={def.kind === 'tel' ? 'tel' : def.kind === 'email' ? 'email' : undefined}
          onChange={(e) => onChange(def.name, e.target.value)}
        />
      )}
      {error && (
        <p id={errId} className="field__error">
          {error}
        </p>
      )}
    </div>
  );
}
