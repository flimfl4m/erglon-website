// Translations (10.4): per language and field, Translated / Outdated / Using <the original's language>, with the
// original beside the input. Products and categories are written in English and translated into the six other
// languages; a news post is written in its own original language and translated into the six others, English
// included. Specifications and tables translate cell by cell in the English structure.
import { useEffect, useState } from 'react';
import { get, post } from '../api';
import { ALL_LANGS, errorText, fieldErrors, LANG_NAMES, type MessageContext } from '../messages';
import type { SpecGroup, SpecTable, TrSummary } from '../types';
import { Badge, confirmDialog, ErrorNotice, Loading, Notice, publishNote, TabPanel, Tabs, toast, useLoad, type TabItem } from '../ui';

type State = 'translated' | 'outdated' | 'missing';
export type TrKind = 'product' | 'category' | 'news';

/** One language of an item: its stored translation, each field's state, and where each text came from. */
export interface TrLangView {
  values: Record<string, unknown>;
  states: Record<string, State>;
  /** 'seed' (came with the site's starting content), 'manual' or 'machine'. */
  origins: Record<string, string>;
  updated_at: string | null;
}

/** translations.php: an item's original and its translation into each target language. */
export interface TrView {
  kind: TrKind;
  id: number;
  name: string;
  /** The language the item is written in: English for products and categories, a post's own language. */
  source: string;
  /** The languages it is translated into, in the site's order. */
  targets: string[];
  /** The original's values, which every translation is checked against. */
  original: Record<string, unknown>;
  /** The fields a complete translation has. */
  fields: string[];
  langs: Record<string, TrLangView>;
  /** Machine translation is set up (a DeepL key, or the mock in tests). */
  machine: boolean;
  revision?: number;
  /** Products: image descriptions and document titles, translated beside the fields. */
  images?: { id: number; alt: string; alt_i18n: Record<string, string>; src: string }[];
  documents?: { id: number; title: string; title_i18n: Record<string, string> }[];
  /** News: an official notice, whose translations the website labels unofficial. */
  official?: boolean;
  /** News: the languages with their own version on the website, the original first (News::langs). */
  own?: string[];
  /** News: the post's pictures, which its text shows with ![…](image:<id>) lines. */
  pictures?: { id: number; src: string; width: number; height: number }[];
  /** News: attachment labels, translated like document titles. */
  attachments?: { id: number; label: string; label_i18n: Record<string, string> }[];
  publish?: unknown;
}

/** The machine action's answer: the view, the fields translated per language, the languages with nothing to do. */
type MachineAnswer = TrView & { done: Record<string, string[]>; skipped?: string[] };

const LABELS: Record<string, string> = {
  name: 'Name',
  summary: 'Summary',
  description_md: 'Description',
  highlights: 'Highlights',
  specs: 'Specification groups',
  spec_tables: 'Tables',
  intro_md: 'Introduction',
  more_md: 'More text',
  title: 'Title',
  excerpt: 'Excerpt',
  description: 'Description for search engines',
  cover_alt: 'Cover picture description',
  body_md: 'Text',
};
const JSON_FIELDS = ['highlights', 'specs', 'spec_tables'];
/** Textarea heights in rows (8 when not listed). One row looks like an input. */
const ROWS: Record<string, number> = { name: 1, title: 2, summary: 3, excerpt: 4, description: 3, cover_alt: 2, body_md: 16 };
/** A language's state after its name on the tab, for screen readers (the dot shows it). */
const SUMMARY_TEXT: Record<TrSummary, string> = {
  source: 'original',
  complete: 'translated',
  outdated: 'has outdated fields',
  partial: 'partly translated',
  none: 'not translated',
};

const labelOf = (f: string) => LABELS[f] ?? f;
const nameOf = (l: string) => LANG_NAMES[l] ?? l;
/** An error message ending as a sentence, so another can follow it. */
const sentence = (s: string) => (/[.!?…]$/.test(s) ? s : `${s}.`);

/** A blank translation in the original's structure: words empty, values and table cells copied (they are mostly figures). */
function blank(field: string, src: unknown): unknown {
  if (field === 'highlights') return (src as string[]).map(() => '');
  if (field === 'specs') return (src as SpecGroup[]).map((g) => ({ title: '', rows: g.rows.map((r) => ({ label: '', value: r.value })) }));
  if (field === 'spec_tables') return (src as SpecTable[]).map((t) => ({ title: '', columns: t.columns.map(() => ''), rows: t.rows.map((r) => [...r]) }));
  return '';
}

/** A field's saved translation, or a blank one when it has none. */
function savedValue(view: TrView, lang: string, f: string): unknown {
  const v = view.langs[lang]?.values[f];
  return v === null || v === undefined || (Array.isArray(v) && !v.length) ? blank(f, view.original[f]) : v;
}

/** Two values of a field are the same text (or the same structure). */
function same(f: string, a: unknown, b: unknown): boolean {
  return JSON_FIELDS.includes(f) ? JSON.stringify(a) === JSON.stringify(b) : String(a ?? '') === String(b ?? '');
}

/** Client-side check of a JSON field before sending ('' when fine). */
function jsonProblem(field: string, v: unknown): string {
  if (field === 'highlights' && (v as string[]).some((h) => !h.trim())) return 'Fill in every highlight.';
  if (field === 'specs' && (v as SpecGroup[]).some((g) => !g.title.trim() || g.rows.some((r) => !r.label.trim() || !r.value.trim())))
    return 'Fill in every group title, label and value.';
  if (field === 'spec_tables' && (v as SpecTable[]).some((t) => !t.title.trim())) return 'Give every table a title.';
  return '';
}

/**
 * A language's state as the lists show it: 'source' for the original; 'complete' when every field is translated and
 * current (for a post, only while the website shows its own version in that language); else 'outdated' when a field
 * is out of date, 'partial' when one is current, else 'none'. The rule of NewsAdmin::summary.
 */
export function translationSummary(view: TrView, lang: string): TrSummary {
  if (lang === view.source) return 'source';
  const s = Object.values(view.langs[lang]?.states ?? {});
  if (s.length && s.every((x) => x === 'translated') && (!view.own || view.own.includes(lang))) return 'complete';
  if (s.some((x) => x === 'outdated')) return 'outdated';
  return s.some((x) => x === 'translated') ? 'partial' : 'none';
}

/** The state of the original and of each translation, in the site's order: a post's `translations` after a change. */
export function translationStates(view: TrView): Record<string, TrSummary> {
  return Object.fromEntries(ALL_LANGS.filter((l) => l === view.source || view.targets.includes(l)).map((l) => [l, translationSummary(view, l)]));
}

/** About how many characters machine translation sends for these languages: the original of each field to translate. */
function quota(view: TrView, langs: readonly string[]): number {
  let n = 0;
  for (const l of langs) {
    for (const f of view.fields) {
      const v = view.original[f];
      if (view.langs[l]?.states[f] !== 'translated' && typeof v === 'string') n += [...v].length;
    }
  }
  return n;
}

export function TranslationsPanel({
  kind,
  id,
  onDirty,
  initialLang,
  onSaved,
}: {
  kind: TrKind;
  id: number;
  onDirty?: (d: boolean) => void;
  /** The language to open first, when the item is translated into it (else the first of its languages). */
  initialLang?: string;
  /** After a change is stored (Save, “Use … instead”, machine translation), with the item's new view. */
  onSaved?: (view: TrView) => void;
}) {
  const ctx: MessageContext | undefined = kind === 'news' ? 'news' : undefined;
  const { data, error, loading, setData } = useLoad(() => get<TrView>('translations', { [kind]: id }), [kind, id]);
  const [chosen, setChosen] = useState<string | null>(initialLang ?? null);
  // Unsaved input only, by field and by image, document or attachment id: anything not here shows what is saved.
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  const [alts, setAlts] = useState<Record<string, string>>({});
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [working, setWorking] = useState<'' | 'save' | 'revert' | 'machine'>('');
  const [progress, setProgress] = useState('');
  const busy = working !== '';

  // The language on screen: the one chosen (or asked for first) when the item is translated into it, else the first.
  const lang = data ? (chosen !== null && data.targets.includes(chosen) ? chosen : (data.targets[0] ?? null)) : null;
  const lv = data && lang ? data.langs[lang] : undefined;
  const saved = (f: string) => (data && lang ? savedValue(data, lang, f) : '');
  const current = (f: string) => (f in edits ? edits[f] : saved(f));
  const changed = data && lv ? data.fields.filter((f) => f in edits && !same(f, edits[f], saved(f))) : [];
  const edited = (input: Record<string, string>, key: number, stored: Record<string, string>) =>
    input[String(key)] !== undefined && input[String(key)] !== (lang ? (stored[lang] ?? '') : '');
  const changedAlts = data?.images?.filter((i) => edited(alts, i.id, i.alt_i18n)) ?? [];
  const changedTitles = data?.documents?.filter((d) => edited(titles, d.id, d.title_i18n)) ?? [];
  const changedLabels = data?.attachments?.filter((a) => edited(labels, a.id, a.label_i18n)) ?? [];
  const dirty = changed.length > 0 || confirm.size > 0 || changedAlts.length > 0 || changedTitles.length > 0 || changedLabels.length > 0;

  // Block bodies: whatever the callback returns must not become an effect's clean-up.
  useEffect(() => {
    onDirty?.(dirty);
  }, [dirty, onDirty]);
  // A panel that closes (another tab, another item) leaves nothing unsaved behind.
  useEffect(
    () => () => {
      onDirty?.(false);
    },
    [onDirty],
  );

  /** Drop all unsaved input of the language on screen. */
  function discard() {
    setEdits({});
    setAlts({});
    setTitles({});
    setLabels({});
    setConfirm(new Set());
    setErrors({});
  }

  /** A change was stored: show the item as it is now. */
  function took(view: TrView) {
    setData(view);
    onSaved?.(view);
  }

  async function switchLang(l: string) {
    if (!lang || l === lang) return;
    if (dirty && !(await confirmDialog({ title: `Discard your unsaved ${nameOf(lang)} changes?`, confirm: 'Discard changes', danger: true }))) return;
    discard();
    setChosen(l);
  }

  function setField(f: string, v: unknown) {
    setEdits((x) => ({ ...x, [f]: v }));
    setConfirmed(f, false);
  }

  function setConfirmed(f: string, on: boolean) {
    setConfirm((c) => {
      if (c.has(f) === on) return c;
      const n = new Set(c);
      if (on) n.add(f);
      else n.delete(f);
      return n;
    });
  }

  async function save() {
    if (!data || !lang) return;
    const values: Record<string, unknown> = {};
    const errs: Record<string, string> = {};
    for (const f of changed) {
      const v = edits[f];
      const problem = JSON_FIELDS.includes(f) ? jsonProblem(f, v) : '';
      if (problem) errs[f] = problem;
      else values[f] = !JSON_FIELDS.includes(f) && String(v ?? '').trim() === '' ? null : v;
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const pick = (list: { id: number }[], input: Record<string, string>) => Object.fromEntries(list.map((x) => [String(x.id), input[String(x.id)] ?? '']));
    setWorking('save');
    try {
      const r = await post<TrView>('translations', {
        action: 'save',
        [`${kind}_id`]: id,
        lang,
        values,
        confirm: [...confirm],
        ...(kind === 'news'
          ? { attachment_labels: pick(changedLabels, labels) }
          : { image_alts: pick(changedAlts, alts), document_titles: pick(changedTitles, titles) }),
      });
      publishNote(r.publish);
      discard();
      took(r);
      toast(`${nameOf(lang)} saved.`);
    } catch (e) {
      setErrors(fieldErrors(e, ctx));
      toast(errorText(e, ctx), 'error');
    } finally {
      setWorking('');
    }
  }

  /** What the website shows once this field's translation is removed. */
  function revertNote(f: string, src: string, name: string): string {
    if (kind !== 'news' || f === 'cover_alt') return `The page shows the ${src} text for this field until it is translated again.`;
    if (f === 'title' || f === 'body_md') return `Until it is translated again, the ${name} page shows the ${src} original with a note.`;
    if (f === 'excerpt') return `Until it is translated again, the ${name} page uses the start of its translated text instead.`;
    return `Until it is translated again, search engines get the ${name} excerpt instead.`;
  }

  async function revert(f: string) {
    if (!data || !lang) return;
    const src = nameOf(data.source);
    if (
      !(await confirmDialog({
        title: `Remove the ${nameOf(lang)} ${labelOf(f).toLowerCase()}?`,
        body: <p>{revertNote(f, src, nameOf(lang))}</p>,
        confirm: `Use ${src}`,
        danger: true,
      }))
    )
      return;
    setWorking('revert');
    try {
      const r = await post<TrView>('translations', { action: 'save', [`${kind}_id`]: id, lang, values: { [f]: null }, confirm: [] });
      publishNote(r.publish);
      // Only this field changed: unsaved input in the others stays.
      setEdits(({ [f]: _field, ...rest }) => rest);
      setErrors(({ [f]: _error, ...rest }) => rest);
      setConfirmed(f, false);
      took(r);
    } catch (e) {
      toast(errorText(e, ctx), 'error');
    } finally {
      setWorking('');
    }
  }

  /**
   * Fill the missing and outdated fields of one language, or of all of them. All languages go one request each, so a
   * single request never waits for six rounds of DeepL; the first failure stops the rest.
   */
  async function machine(all: boolean) {
    if (!data || !lang) return;
    const langs = all ? data.targets : [lang];
    if (dirty && !(await confirmDialog({ title: 'Discard your unsaved changes?', body: <p>Machine translation reloads this language.</p>, confirm: 'Discard and translate', danger: true }))) return;
    // A post's text can be long, and DeepL counts every character against the plan.
    const chars = kind === 'news' ? quota(data, langs) : 0;
    if (
      chars > 0 &&
      !(await confirmDialog({
        title: all ? 'Machine-translate into all six languages?' : `Machine-translate into ${nameOf(lang)}?`,
        body: <p>This sends about {chars.toLocaleString('en-GB')} characters to DeepL (counted against the plan’s quota).</p>,
        confirm: 'Translate',
      }))
    )
      return;
    discard();
    setWorking('machine');
    const finished: string[] = [];
    let fields = 0;
    // Every publish covers all pages, so only the last one's result matters.
    let publish: unknown = null;
    try {
      for (const [i, l] of langs.entries()) {
        setProgress(langs.length > 1 ? `Translating into ${nameOf(l)} (${i + 1} of ${langs.length})…` : `Translating into ${nameOf(l)}…`);
        let r: MachineAnswer;
        try {
          r = await post<MachineAnswer>('translations', { action: 'machine', [`${kind}_id`]: id, langs: [l] });
        } catch (e) {
          const why = errorText(e, ctx);
          publishNote(publish);
          toast(all ? `Stopped at ${nameOf(l)}: ${sentence(why)} Finished: ${finished.map(nameOf).join(', ') || 'none'}.` : why, 'error');
          return;
        }
        publish = r.publish ?? publish;
        took(r);
        fields += Object.values(r.done).reduce((a, b) => a + b.length, 0);
        finished.push(l);
      }
      publishNote(publish);
      toast(fields ? `${fields} field(s) machine translated. Check them: they keep a “Machine translated” badge until someone confirms them.` : 'Nothing needed translating.');
    } finally {
      setWorking('');
      setProgress('');
    }
  }

  if (loading && !data) return <Loading />;
  if (error) return <ErrorNotice error={error} context={ctx} />;
  if (!data || !lang || !lv) return null;

  const SRC = nameOf(data.source);
  const NAME = nameOf(lang);
  const own = data.own?.includes(lang) ?? false;
  // The website labels the page “Machine translation” while a field it shows came from the machine unchecked.
  const unchecked = own && data.fields.some((f) => lv.states[f] === 'translated' && lv.origins[f] === 'machine');
  const tabs: TabItem[] = data.targets.map((l) => {
    const s = translationSummary(data, l);
    return {
      id: l,
      label: (
        <>
          {nameOf(l)} <span className={`dot dot--${s}`} aria-hidden="true">{l}</span>
          <span className="sr-only">({SUMMARY_TEXT[s]})</span>
        </>
      ),
    };
  });
  const stateLabel: Record<State, string> = { translated: 'Translated', outdated: 'Outdated', missing: `Using ${SRC}` };

  return (
    <div className="stack">
      {data.official ? (
        <Notice>
          This is an official notice. Every translation is published as an unofficial translation, for information only; the {SRC} original and its
          documents remain the only authoritative version. Machine translations are also labelled “Machine translation” until someone checks them.
        </Notice>
      ) : null}

      <Tabs idBase="tr-lang" label="Language" items={tabs} current={lang} onSelect={(l) => void switchLang(l)} />

      <TabPanel idBase="tr-lang" current={lang} className="panel">
        <div className="panel__head">
          <h2>{NAME}</h2>
          {data.machine ? (
            <div className="row">
              <span className="muted" role="status">
                {progress}
              </span>
              <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void machine(false)}>
                Translate missing and outdated ({NAME})
              </button>
              <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void machine(true)}>
                … in all six languages
              </button>
            </div>
          ) : null}
        </div>
        {kind === 'news' ? (
          <>
            <p className="muted" style={{ marginBottom: 8 }}>
              A translation is used only while it matches the current {SRC}. When someone edits the {SRC}, it is marked
              <strong> Outdated</strong> until it is updated or confirmed. The {NAME} page has its own version while its title and text are translated and
              up to date; otherwise it shows the {SRC} original with a note. A missing excerpt or description is made from the translated text.
            </p>
            <p style={{ marginBottom: 8 }}>
              {own ? `The ${NAME} page shows this translation.` : `For now the ${NAME} page shows the ${SRC} original with a note.`}
              {unchecked ? ' It is labelled “Machine translation” until every machine-translated field is checked.' : ''}
            </p>
          </>
        ) : (
          <p className="muted" style={{ marginBottom: 8 }}>
            A field shows in {NAME} only while its translation matches the current {SRC}. When someone edits the {SRC}, the translation is marked
            <strong> Outdated</strong> and the website shows {SRC} for that field until the translation is updated or confirmed.
          </p>
        )}

        {/* Each row: the original on the left, the translation on the right. A column's items stay together at the
            top when the other column is taller (a post's text). */}
        {data.fields.map((f) => {
          const state = lv.states[f] ?? 'missing';
          const origin = lv.origins[f];
          const isJson = JSON_FIELDS.includes(f);
          const hintId = kind === 'news' && f === 'body_md' ? `tr-hint-${f}` : '';
          const errId = errors[f] ? `tr-err-${f}` : '';
          const describedBy = [hintId, errId].filter(Boolean).join(' ') || undefined;
          return (
            <div className="tr-field" key={f}>
              <div className="stack" style={{ gap: 8, alignContent: 'start' }}>
                <div className="row">
                  <strong style={{ color: 'var(--color-white)' }}>{labelOf(f)}</strong>
                  <Badge kind={state}>{stateLabel[state]}</Badge>
                  {origin === 'machine' && state !== 'missing' ? <Badge kind="machine">Machine translated</Badge> : null}
                  {origin === 'seed' && state !== 'missing' ? <Badge kind="draft">Imported</Badge> : null}
                </div>
                <span className="label">{SRC}</span>
                <SourceText field={f} value={data.original[f]} lang={data.source} />
              </div>
              <div className="stack" style={{ gap: 8, alignContent: 'start' }}>
                {state === 'outdated' ? (
                  <Notice kind="warn">The {SRC} changed after this was translated. Update the translation, or tick “Still correct” if it still says the same.</Notice>
                ) : null}
                {isJson ? (
                  <JsonEditor field={f} src={data.original[f]} value={current(f)} lang={lang} describedBy={describedBy} onChange={(v) => setField(f, v)} />
                ) : (
                  <textarea
                    className={`textarea ${f.endsWith('_md') ? 'textarea--code' : ''}`}
                    aria-label={`${labelOf(f)} in ${NAME}`}
                    aria-describedby={describedBy}
                    aria-invalid={errors[f] ? true : undefined}
                    lang={lang}
                    rows={ROWS[f] ?? 8}
                    style={ROWS[f] === 1 ? { minHeight: 44 } : undefined}
                    value={String(current(f) ?? '')}
                    placeholder={state === 'missing' ? `Not translated: the ${SRC} shows` : undefined}
                    onChange={(e) => setField(f, e.target.value)}
                  />
                )}
                {errors[f] ? (
                  <span className="field__error" id={errId}>
                    {errors[f]}
                  </span>
                ) : null}
                {hintId ? (
                  <span className="field__hint" id={hintId}>
                    Keep the Markdown as it is: picture lines keep their (image:N), links keep their address in ( ), and lines between ``` stay unchanged.
                    Translate the words, including a picture’s description in [ ].
                  </span>
                ) : null}
                {kind === 'news' && f === 'body_md' && data.pictures?.length ? (
                  <details className="disclosure">
                    <summary>Pictures in this post</summary>
                    <ul className="pic-grid pic-grid--sm">
                      {data.pictures.map((p) => (
                        <li className="pic-card" key={p.id}>
                          <img src={p.src} alt="" width={p.width} height={p.height} loading="lazy" />
                          <code>image:{p.id}</code>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
                <div className="row">
                  {state === 'outdated' || (state === 'translated' && origin === 'machine') ? (
                    <label className="check">
                      <input type="checkbox" checked={confirm.has(f)} disabled={changed.includes(f)} onChange={(e) => setConfirmed(f, e.target.checked)} />
                      {state === 'outdated' ? 'Still correct' : 'Checked: the translation is right'}
                    </label>
                  ) : null}
                  {state !== 'missing' ? (
                    <button type="button" className="btn btn--sm btn--ghost" disabled={busy} onClick={() => void revert(f)}>
                      Use {SRC} instead
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })}

        {data.images?.length ? (
          <div className="tr-field">
            <div className="stack" style={{ gap: 8, alignContent: 'start' }}>
              <strong style={{ color: 'var(--color-white)' }}>Image descriptions</strong>
              <span className="muted">Read aloud by screen readers. Empty: the {SRC} description is used.</span>
            </div>
            <div className="stack" style={{ gap: 10, alignContent: 'start' }}>
              {data.images.map((img) => (
                <div className="row" key={img.id} style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                  <img className="thumb" src={img.src} alt="" />
                  <div className="field" style={{ flex: 1 }}>
                    <label className="field__hint" htmlFor={`tra-${img.id}`}>
                      {SRC}: <span lang={data.source}>{img.alt}</span>
                    </label>
                    <input
                      id={`tra-${img.id}`}
                      className="input"
                      lang={lang}
                      maxLength={300}
                      value={alts[String(img.id)] ?? img.alt_i18n[lang] ?? ''}
                      onChange={(e) => setAlts((a) => ({ ...a, [String(img.id)]: e.target.value }))}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {data.documents?.length ? (
          <div className="tr-field">
            <div className="stack" style={{ gap: 8, alignContent: 'start' }}>
              <strong style={{ color: 'var(--color-white)' }}>Document titles</strong>
              <span className="muted">Empty: the {SRC} title is used.</span>
            </div>
            <div className="stack" style={{ gap: 10, alignContent: 'start' }}>
              {data.documents.map((d) => (
                <div className="field" key={d.id}>
                  <label className="field__hint" htmlFor={`trd-${d.id}`}>
                    {SRC}: <span lang={data.source}>{d.title}</span>
                  </label>
                  <input
                    id={`trd-${d.id}`}
                    className="input"
                    lang={lang}
                    maxLength={190}
                    value={titles[String(d.id)] ?? d.title_i18n[lang] ?? ''}
                    onChange={(e) => setTitles((t) => ({ ...t, [String(d.id)]: e.target.value }))}
                  />
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {data.attachments?.length ? (
          <div className="tr-field">
            <div className="stack" style={{ gap: 8, alignContent: 'start' }}>
              <strong style={{ color: 'var(--color-white)' }}>Attachment labels</strong>
              <span className="muted">Empty: the {SRC} label is shown.</span>
            </div>
            <div className="stack" style={{ gap: 10, alignContent: 'start' }}>
              {data.attachments.map((a) => (
                <div className="field" key={a.id}>
                  <label className="field__hint" htmlFor={`trl-${a.id}`}>
                    {SRC}: <span lang={data.source}>{a.label}</span>
                  </label>
                  <input
                    id={`trl-${a.id}`}
                    className="input"
                    lang={lang}
                    maxLength={190}
                    value={labels[String(a.id)] ?? a.label_i18n[lang] ?? ''}
                    onChange={(e) => setLabels((x) => ({ ...x, [String(a.id)]: e.target.value }))}
                  />
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <div className="sticky-bar">
          <span className="muted">{dirty ? 'Unsaved changes' : 'No changes'}</span>
          <div className="row">
            <button type="button" className="btn" disabled={!dirty || busy} onClick={discard}>
              Undo changes
            </button>
            <button type="button" className="btn btn--primary" disabled={!dirty || busy} onClick={() => void save()}>
              {working === 'save' ? 'Saving…' : `Save ${NAME}`}
            </button>
          </div>
        </div>
      </TabPanel>
    </div>
  );
}

/** The original of one field, in its own language. Specifications and tables show theirs beside each input. */
function SourceText({ field, value, lang }: { field: string; value: unknown; lang: string }) {
  if (field === 'highlights')
    return (
      <ul className="tr-field__src" lang={lang} style={{ margin: 0, paddingLeft: 28 }}>
        {(value as string[]).map((h, i) => (
          <li key={i}>{h}</li>
        ))}
      </ul>
    );
  if (field === 'specs' || field === 'spec_tables') return <p className="tr-field__src">Shown cell by cell beside each input →</p>;
  return (
    <div className="tr-field__src" lang={lang}>
      {String(value ?? '')}
    </div>
  );
}

function JsonEditor({
  field,
  src,
  value: raw,
  lang,
  describedBy,
  onChange,
}: {
  field: string;
  src: unknown;
  value: unknown;
  lang: string;
  describedBy?: string;
  onChange: (v: unknown) => void;
}) {
  const value = raw ?? blank(field, src);
  if (field === 'highlights') {
    const v = value as string[];
    const e = src as string[];
    return (
      <div className="stack" style={{ gap: 6 }}>
        {e.map((h, i) => (
          <input
            key={i}
            className="input input--sm"
            aria-label={`Highlight ${i + 1}`}
            aria-describedby={describedBy}
            lang={lang}
            placeholder={h}
            maxLength={100}
            value={v[i] ?? ''}
            onChange={(ev) => onChange(v.map((x, j) => (j === i ? ev.target.value : x)))}
          />
        ))}
      </div>
    );
  }
  if (field === 'specs') {
    const v = value as SpecGroup[];
    const e = src as SpecGroup[];
    const setG = (gi: number, g: SpecGroup) => onChange(v.map((x, j) => (j === gi ? g : x)));
    return (
      <div className="stack" style={{ gap: 12 }}>
        {e.map((g, gi) => (
          <div className="group" key={gi}>
            <input
              className="input input--sm"
              aria-label={`Group ${gi + 1} title`}
              aria-describedby={describedBy}
              lang={lang}
              placeholder={g.title}
              value={v[gi]?.title ?? ''}
              onChange={(ev) => setG(gi, { ...v[gi], title: ev.target.value })}
            />
            {g.rows.map((r, ri) => (
              <div className="spec-row" key={ri} style={{ gridTemplateColumns: '1fr 1fr' }}>
                <input
                  className="input input--sm"
                  aria-label={`Group ${gi + 1}, row ${ri + 1} label (English: ${r.label})`}
                  aria-describedby={describedBy}
                  lang={lang}
                  placeholder={r.label}
                  value={v[gi]?.rows[ri]?.label ?? ''}
                  onChange={(ev) => setG(gi, { ...v[gi], rows: v[gi].rows.map((x, j) => (j === ri ? { ...x, label: ev.target.value } : x)) })}
                />
                <input
                  className="input input--sm"
                  aria-label={`Group ${gi + 1}, row ${ri + 1} value (English: ${r.value})`}
                  aria-describedby={describedBy}
                  lang={lang}
                  title={`English: ${r.value}`}
                  value={v[gi]?.rows[ri]?.value ?? ''}
                  onChange={(ev) => setG(gi, { ...v[gi], rows: v[gi].rows.map((x, j) => (j === ri ? { ...x, value: ev.target.value } : x)) })}
                />
              </div>
            ))}
          </div>
        ))}
        <span className="field__hint">Labels show the English as a grey hint. Values start as the English: change only words, keep figures and units.</span>
      </div>
    );
  }
  const v = value as SpecTable[];
  const e = src as SpecTable[];
  const setT = (ti: number, t: SpecTable) => onChange(v.map((x, j) => (j === ti ? t : x)));
  return (
    <div className="stack" style={{ gap: 12 }}>
      {e.map((t, ti) => (
        <div className="group" key={ti}>
          <input
            className="input input--sm"
            aria-label={`Table ${ti + 1} title`}
            aria-describedby={describedBy}
            lang={lang}
            placeholder={t.title}
            value={v[ti]?.title ?? ''}
            onChange={(ev) => setT(ti, { ...v[ti], title: ev.target.value })}
          />
          <div className="grid-table">
            <table>
              <thead>
                <tr>
                  {t.columns.map((c, ci) => (
                    <th key={ci}>
                      <input
                        className="input input--sm"
                        aria-label={`Column ${ci + 1} heading (English: ${c})`}
                        aria-describedby={describedBy}
                        lang={lang}
                        placeholder={c}
                        value={v[ti]?.columns[ci] ?? ''}
                        onChange={(ev) => setT(ti, { ...v[ti], columns: v[ti].columns.map((x, j) => (j === ci ? ev.target.value : x)) })}
                      />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.rows.map((r, ri) => (
                  <tr key={ri}>
                    {r.map((cell, ci) => (
                      <td key={ci}>
                        <input
                          className="input input--sm"
                          aria-label={`Row ${ri + 1}, column ${ci + 1} (English: ${cell})`}
                          aria-describedby={describedBy}
                          lang={lang}
                          title={`English: ${cell}`}
                          value={v[ti]?.rows[ri]?.[ci] ?? ''}
                          onChange={(ev) => setT(ti, { ...v[ti], rows: v[ti].rows.map((row, j) => (j === ri ? row.map((x, k) => (k === ci ? ev.target.value : x)) : row)) })}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}
