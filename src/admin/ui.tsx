// Small shared pieces for the admin screens.
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { activityText, errorText, LANG_NAMES, OTHER_LANGS, type MessageContext } from './messages';
import { takeFocusRequest } from './router';

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden="true" />
      {label}
    </div>
  );
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'ok' | 'warn' | 'error'; children: ReactNode }) {
  return (
    <div className={`notice notice--${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

export function ErrorNotice({ error, context }: { error: unknown; context?: MessageContext }) {
  if (!error) return null;
  return <Notice kind="error">{errorText(error, context)}</Notice>;
}

/** The screen's title. `titleLang` marks a title in another language (a post's original). */
export function PageHead({ title, kicker, titleLang, children }: { title: ReactNode; kicker?: ReactNode; titleLang?: string; children?: ReactNode }) {
  useEffect(() => {
    if (typeof title === 'string') document.title = `${title} | ERGLON admin`;
  }, [title]);
  // After a move to another screen its heading takes focus, so a screen reader starts reading there.
  useEffect(() => {
    if (takeFocusRequest()) document.getElementById('page-title')?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="page-head">
      <div className="page-head__title">
        {kicker ? <span className="label">{kicker}</span> : null}
        <h1 tabIndex={-1} id="page-title" lang={titleLang}>
          {title}
        </h1>
      </div>
      {children ? <div className="page-head__actions">{children}</div> : null}
    </div>
  );
}

interface FieldProps {
  label: ReactNode;
  required?: boolean;
  hint?: ReactNode;
  error?: string;
  counter?: { value: number; max: number };
  children: (ids: { id: string; describedBy: string | undefined; invalid: boolean }) => ReactNode;
  className?: string;
}

/** A labelled control with its hint, error and optional character counter wired to aria-describedby. */
export function Field({ label, required, hint, error, counter, children, className = '' }: FieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : '';
  const errId = error ? `${id}-err` : '';
  const describedBy = [hintId, errId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`field ${className}`}>
      <label className="field__label" htmlFor={id}>
        <span>
          {label}
          {required ? (
            <span className="req" aria-hidden="true">
              {' '}*
            </span>
          ) : null}
          {required ? <span className="sr-only"> (required)</span> : null}
        </span>
        {counter ? (
          <span className={`counter ${counter.value > counter.max ? 'counter--over' : ''}`} aria-hidden="true">
            {counter.value}/{counter.max}
          </span>
        ) : null}
      </label>
      {children({ id, describedBy, invalid: Boolean(error) })}
      {hint ? (
        <span className="field__hint" id={hintId}>
          {hint}
        </span>
      ) : null}
      {error ? (
        <span className="field__error" id={errId}>
          {error}
        </span>
      ) : null}
    </div>
  );
}

export function TextField(props: {
  label: ReactNode;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  hint?: ReactNode;
  error?: string;
  type?: string;
  max?: number;
  autoComplete?: string;
  readOnly?: boolean;
  inputMode?: 'text' | 'decimal' | 'numeric' | 'email' | 'url';
  placeholder?: string;
  className?: string;
  /** The language of the text typed here, when it isn't English (a post's original, a translation). */
  lang?: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const { label, value, onChange, required, hint, error, type = 'text', max, autoComplete, readOnly, inputMode, placeholder, className, lang, inputRef } = props;
  return (
    <Field label={label} required={required} hint={hint} error={error} className={className} counter={max ? { value: [...value].length, max } : undefined}>
      {({ id, describedBy, invalid }) => (
        <input
          ref={inputRef}
          id={id}
          lang={lang}
          className="input"
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required={required}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          autoComplete={autoComplete}
          readOnly={readOnly}
          inputMode={inputMode}
          placeholder={placeholder}
        />
      )}
    </Field>
  );
}

export function TextArea(props: {
  label: ReactNode;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  hint?: ReactNode;
  error?: string;
  max?: number;
  rows?: number;
  code?: boolean;
  className?: string;
  /** The language of the text typed here, when it isn't English (a post's original, a translation). */
  lang?: string;
  inputRef?: Ref<HTMLTextAreaElement>;
}) {
  const { label, value, onChange, required, hint, error, max, rows = 5, code, className, lang, inputRef } = props;
  return (
    <Field label={label} required={required} hint={hint} error={error} className={className} counter={max ? { value: [...value].length, max } : undefined}>
      {({ id, describedBy, invalid }) => (
        <textarea
          ref={inputRef}
          id={id}
          lang={lang}
          className={`textarea ${code ? 'textarea--code' : ''}`}
          value={value}
          rows={rows}
          onChange={(e) => onChange(e.target.value)}
          required={required}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
        />
      )}
    </Field>
  );
}

export function SelectField<T extends string>(props: {
  label: ReactNode;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  required?: boolean;
  hint?: ReactNode;
  error?: string;
  className?: string;
}) {
  const { label, value, onChange, options, required, hint, error, className } = props;
  return (
    <Field label={label} required={required} hint={hint} error={error} className={className}>
      {({ id, describedBy, invalid }) => (
        <select
          id={id}
          className="select"
          value={value}
          onChange={(e) => onChange(e.target.value as T)}
          required={required}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function Check({ label, checked, onChange, hint }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: ReactNode }) {
  return (
    <div className="field">
      <label className="check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>{label}</span>
      </label>
      {hint ? <span className="field__hint">{hint}</span> : null}
    </div>
  );
}

export function Badge({ kind, children }: { kind: string; children: ReactNode }) {
  return <span className={`badge badge--${kind}`}>{children}</span>;
}

export function Pager({ page, per, total, onPage }: { page: number; per: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / per));
  if (total <= per) return <div className="pager muted">{total === 1 ? '1 item' : `${total} items`}</div>;
  return (
    <nav className="pager" aria-label="Pages">
      <span className="muted">
        {(page - 1) * per + 1}–{Math.min(total, page * per)} of {total}
      </span>
      <div className="row">
        <button type="button" className="btn btn--sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </button>
        <span className="mono" aria-current="page">
          Page {page} of {pages}
        </span>
        <button type="button" className="btn btn--sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </button>
      </div>
    </nav>
  );
}

// ---------- tabs ----------

export interface TabItem {
  id: string;
  label: ReactNode;
  disabled?: boolean;
  title?: string;
}

const tabId = (idBase: string, id: string) => `${idBase}-tab-${id}`;
const panelId = (idBase: string) => `${idBase}-panel`;

/**
 * A row of tabs for one TabPanel with the same idBase. The arrow keys move between the tabs (Home and End to the
 * ends); Enter, Space or a click opens one. Only the open tab is in the Tab order.
 */
export function Tabs({ idBase, label, items, current, onSelect }: { idBase: string; label: string; items: readonly TabItem[]; current: string; onSelect: (id: string) => void }) {
  const enabled = items.filter((t) => !t.disabled);
  // If the open tab is missing or disabled, the first enabled one keeps the row reachable with the Tab key.
  const reachable = enabled.some((t) => t.id === current) ? current : enabled[0]?.id;

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, id: string) {
    const i = enabled.findIndex((t) => t.id === id);
    const n = enabled.length;
    const to =
      e.key === 'ArrowRight' ? enabled[(i + 1) % n] : e.key === 'ArrowLeft' ? enabled[(i - 1 + n) % n] : e.key === 'Home' ? enabled[0] : e.key === 'End' ? enabled[n - 1] : null;
    if (!to) return;
    e.preventDefault();
    document.getElementById(tabId(idBase, to.id))?.focus();
  }

  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {items.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          className="tab"
          id={tabId(idBase, t.id)}
          aria-selected={t.id === current}
          aria-controls={panelId(idBase)}
          tabIndex={t.id === reachable ? 0 : -1}
          disabled={t.disabled}
          title={t.title}
          onClick={() => onSelect(t.id)}
          onKeyDown={(e) => onKeyDown(e, t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** The content of the open tab of the Tabs with the same idBase. */
export function TabPanel({ idBase, current, children, className }: { idBase: string; current: string; children: ReactNode; className?: string }) {
  return (
    <div role="tabpanel" id={panelId(idBase)} aria-labelledby={tabId(idBase, current)} className={className}>
      {children}
    </div>
  );
}

// ---------- small pieces ----------

/** Upload progress, `value` from 0 to 1. */
export function ProgressBar({ value, label }: { value: number; label: string }) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <span className="progress" role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${pct}%` }} />
    </span>
  );
}

/** After a 409 conflict: someone else saved this item first. `onLoad` reloads it (dropping the unsaved changes). */
export function ConflictNotice({ what, onLoad }: { what: 'product' | 'post'; onLoad: () => void }) {
  return (
    <Notice kind="error">
      Someone else changed this {what} while you were editing it.{' '}
      <button type="button" className="btn btn--sm" onClick={onLoad}>
        Load their version
      </button>{' '}
      (your unsaved changes will be lost; copy anything you need first).
    </Notice>
  );
}

const DOT_LABELS: Record<string, string> = { complete: 'translated', outdated: 'outdated', partial: 'partly translated' };

/**
 * One small box per language with its translation state. Products and categories show the six languages they are
 * translated into; a post shows all seven, with its original language (`source`) marked.
 */
export function TranslationDots({ states, langs = OTHER_LANGS, source }: { states: Record<string, string>; langs?: readonly string[]; source?: string }) {
  const isSource = (l: string) => l === source || states[l] === 'source';
  const label = langs.map((l) => `${LANG_NAMES[l] ?? l}: ${isSource(l) ? 'original' : (DOT_LABELS[states[l]] ?? 'not translated')}`).join(', ');
  return (
    <span className="dots" role="img" aria-label={label} title={label}>
      {langs.map((l) => (
        <span key={l} className={`dot dot--${isSource(l) ? 'source' : (states[l] ?? 'none')}`} aria-hidden="true">
          {l}
        </span>
      ))}
    </span>
  );
}

/** A post without a cover picture shows its date on a plate instead, as on the website ('2025-09-01' → 01, 09 / 2025). */
export function DatePlate({ date }: { date: string }) {
  const [y = '', m = '', d = ''] = date.slice(0, 10).split('-');
  return (
    <span className="date-plate" aria-hidden="true">
      <span className="date-plate__day">{d}</span>
      <span className="date-plate__ym">{`${m} / ${y}`}</span>
    </span>
  );
}

// ---------- modal dialog ----------

/**
 * A modal dialog (the browser traps focus and makes the page behind it inert). Escape closes it unless it is not
 * `dismissible`. Focus goes back where it was when it closes. The content is rendered only while it is open.
 */
export function Modal({
  open,
  title,
  onClose,
  children,
  dismissible = true,
  wide = false,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  dismissible?: boolean;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const latest = useRef({ open, dismissible, onClose });
  useEffect(() => {
    latest.current = { open, dismissible, onClose };
  });
  /** Set while this component closes the dialog itself, so that close event isn't taken for the browser's. */
  const closing = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!el.open) el.showModal();
    return () => {
      if (el.open) {
        closing.current = true;
        el.close();
      }
      if (back?.isConnected) back.focus({ preventScroll: true });
    };
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`dialog ${wide ? 'dialog--wide' : ''}`}
      aria-labelledby={titleId}
      onCancel={(e) => {
        // A cancel the browser won't let us stop closes the dialog anyway: the close handler below deals with it.
        if (!e.cancelable) return;
        e.preventDefault();
        if (dismissible) onClose();
      }}
      onClose={() => {
        if (closing.current) {
          closing.current = false;
          return;
        }
        // The browser closed it (it may, after Escape is pressed twice): follow it, or open it again if it must stay.
        const now = latest.current;
        if (!now.open || ref.current?.open) return;
        if (now.dismissible) now.onClose();
        else ref.current?.showModal();
      }}
    >
      {open ? (
        <div className="dialog__body">
          <h2 id={titleId}>{title}</h2>
          {children}
        </div>
      ) : null}
    </dialog>
  );
}

// ---------- confirm dialog ----------

interface ConfirmOptions {
  title: string;
  body?: ReactNode;
  confirm: string;
  danger?: boolean;
}

let openConfirm: ((o: ConfirmOptions) => Promise<boolean>) | null = null;

/** Ask once, in a real modal dialog (focus trapped by the browser). */
export function confirmDialog(o: ConfirmOptions): Promise<boolean> {
  return openConfirm ? openConfirm(o) : Promise.resolve(window.confirm(o.title));
}

export function ConfirmHost() {
  const ref = useRef<HTMLDialogElement>(null);
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);
  const titleId = useId();

  useEffect(() => {
    openConfirm = (o) =>
      new Promise<boolean>((resolve) => {
        resolver.current = resolve;
        setOpts(o);
      });
    return () => {
      openConfirm = null;
    };
  }, []);

  useEffect(() => {
    if (opts && ref.current && !ref.current.open) ref.current.showModal();
  }, [opts]);

  const close = useCallback((v: boolean) => {
    ref.current?.close();
    setOpts(null);
    resolver.current?.(v);
    resolver.current = null;
  }, []);

  return (
    <dialog ref={ref} className="dialog" aria-labelledby={titleId} onCancel={(e) => {
        e.preventDefault();
        close(false);
      }}>
      {opts ? (
        <div className="dialog__body">
          <h2 id={titleId}>{opts.title}</h2>
          {opts.body ? <div className="stack">{opts.body}</div> : null}
          <div className="row row--end">
            <button type="button" className="btn" onClick={() => close(false)}>
              Cancel
            </button>
            <button type="button" className={`btn ${opts.danger ? 'btn--danger' : 'btn--primary'}`} onClick={() => close(true)}>
              {opts.confirm}
            </button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

// ---------- toasts ----------

interface Toast {
  id: number;
  kind: 'ok' | 'error' | 'warn';
  text: string;
}
let pushToast: ((t: Omit<Toast, 'id'>) => void) | null = null;
export function toast(text: string, kind: Toast['kind'] = 'ok'): void {
  pushToast?.({ text, kind });
}

export function ToastHost() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    let n = 0;
    pushToast = (t) => {
      const id = ++n;
      setItems((list) => [...list.slice(-3), { ...t, id }]);
      window.setTimeout(() => setItems((list) => list.filter((x) => x.id !== id)), t.kind === 'error' ? 9000 : 4500);
    };
    return () => {
      pushToast = null;
    };
  }, []);
  return (
    <div className="toasts" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`notice notice--${t.kind} toast`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

// ---------- data loading ----------

/** Load once per key; reload() refetches. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]): { data: T | null; error: unknown; loading: boolean; reload: () => void; setData: (d: T) => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    load()
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { data, error, loading, reload: () => setTick((t) => t + 1), setData };
}

/** A password generator for temporary passwords (16 characters, no look-alikes). */
export function generatePassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-';
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => chars[b % chars.length]).join('');
}

/** Publishing feedback after a change: silent on success, a warning when pages couldn't be written. */
export function publishNote(publish: unknown): void {
  const p = publish as { ok?: boolean; error?: string } | null | undefined;
  if (p && p.ok === false && p.error !== 'inactive') {
    toast(
      p.error === 'not_writable'
        ? 'Saved, but the server can’t write the site’s pages. The change shows in the catalogue but not in shared links until this is fixed (see the Dashboard).'
        : p.error === 'news_failed'
          ? 'Saved, but the news pages couldn’t be updated. Try “Republish all pages” on the Dashboard; if it keeps failing, tell the agency.'
          : 'Saved, but the pages couldn’t be updated. Try “Republish all pages” on the Dashboard.',
      'warn',
    );
  }
}

/** One audit-log entry as a sentence, linking to the product or enquiry it concerns. */
export function ActivityText({ e }: { e: { action: string; entity: string | null; entity_id: number | null } }) {
  const { text, target, href } = activityText(e);
  if (!target) return <>{text}</>;
  return (
    <>
      {text} {href ? <a href={href}>{target}</a> : target}
    </>
  );
}
