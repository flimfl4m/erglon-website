// "Change the original language" (news.php set_source): correct the label of a text written in another language, or
// make a complete translation the original. The post's translations are checked against the original from then on.
import { useId, useState, type FormEvent } from 'react';
import { ApiError, post as postJson } from '../api';
import { errorText, fieldErrors, LANG_NAMES, targetsOf } from '../messages';
import type { NewsPost } from '../types';
import { Modal, Notice, publishNote, SelectField, toast } from '../ui';
import { useMediaChanges } from './Pictures';
import { withRevision, type PostAnswer } from './draft';

type Mode = 'relabel' | 'swap';

interface Props {
  open: boolean;
  onClose: () => void;
  /** The post as saved. */
  post: NewsPost;
  /** The Details tab has unsaved changes: they would be lost, so the language can't change yet. */
  dirty: boolean;
  /** The language changed: the post as stored now. */
  onChanged: (post: NewsPost) => void;
  /** Someone else changed the post meanwhile (409 conflict). */
  onConflict: () => void;
}

const nameOf = (l: string) => LANG_NAMES[l] ?? l;

export function SourceDialog({ open, onClose, post, dirty, onChanged, onConflict }: Props) {
  return (
    <Modal open={open} title="Change the original language" onClose={onClose}>
      {/* Rendered only while the dialog is open, so every opening starts afresh. */}
      <SourceForm post={post} dirty={dirty} onChanged={onChanged} onConflict={onConflict} onClose={onClose} />
    </Modal>
  );
}

function SourceForm({ post, dirty, onChanged, onConflict, onClose }: Omit<Props, 'open'>) {
  const change = useMediaChanges(post);
  const group = useId();
  const noneId = useId();
  const others = targetsOf(post.source_lang);
  const complete = others.filter((l) => post.translations[l] === 'complete');
  const [mode, setMode] = useState<Mode>('relabel');
  const [relabelTo, setRelabelTo] = useState<string>(others[0] ?? '');
  const [swapTo, setSwapTo] = useState<string>(complete[0] ?? '');
  // Languages news.php said have a translation row with text, though no field of it counts (it only translates a
  // field the original leaves empty): relabelling deletes it too, so the warning shows for them as well.
  const [withText, setWithText] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const from = nameOf(post.source_lang);
  const lang = mode === 'relabel' ? relabelTo : swapTo;
  const discard = mode === 'relabel' && ((post.translations[relabelTo] ?? 'none') !== 'none' || withText.has(relabelTo));

  function choose(m: Mode) {
    setMode(m);
    setErrors({});
    setProblem('');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (dirty || busy || !lang) return;
    setBusy(true);
    setErrors({});
    setProblem('');
    try {
      const r = await change((revision) =>
        postJson<PostAnswer>('news', { action: 'set_source', id: post.id, revision, lang, mode, discard }).then(withRevision),
      );
      publishNote(r.publish);
      toast(`The original language is now ${nameOf(r.post.source_lang)}.`);
      onChanged(r.post);
    } catch (err) {
      const f = fieldErrors(err, 'news');
      setErrors(f);
      if (err instanceof ApiError && err.code === 'translation_exists') {
        setWithText((s) => new Set(s).add(lang));
        setProblem(`There is already a ${nameOf(lang)} translation. To delete it and correct the label, press “Change the original language” again.`);
      } else {
        if (err instanceof ApiError && err.code === 'conflict') onConflict();
        // A field error shows under its field; anything else here.
        if (!f.lang) setProblem(f.mode ?? errorText(err, 'news'));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <p>
        The post is written in <strong>{from}</strong>. Its translations are made from the original and checked against it.
      </p>
      <fieldset className="fieldset stack">
        <legend>What do you want to do?</legend>
        <div className="stack">
          <label className="check">
            <input type="radio" name={group} checked={mode === 'relabel'} onChange={() => choose('relabel')} />
            <span>The text is in another language: correct the label</span>
          </label>
          {mode === 'relabel' ? (
            <>
              <SelectField
                label="Language of the text"
                value={relabelTo}
                onChange={(v) => {
                  setRelabelTo(v);
                  setErrors({});
                  setProblem('');
                }}
                options={others.map((l) => ({ value: l, label: nameOf(l) }))}
                error={errors.lang}
              />
              {discard ? (
                <Notice kind="warn">
                  The {nameOf(relabelTo)} translation will be deleted: a post can’t be translated into its own original language.
                </Notice>
              ) : null}
            </>
          ) : null}
        </div>
        <div className="stack">
          <label className="check">
            <input
              type="radio"
              name={group}
              checked={mode === 'swap'}
              onChange={() => choose('swap')}
              disabled={complete.length === 0}
              aria-describedby={complete.length === 0 ? noneId : undefined}
            />
            <span>Make a translation the original</span>
          </label>
          {complete.length === 0 ? (
            <span className="field__hint" id={noneId}>
              No language has a complete, current translation yet.
            </span>
          ) : null}
          {mode === 'swap' ? (
            <>
              <SelectField
                label="The new original"
                value={swapTo}
                onChange={(v) => {
                  setSwapTo(v);
                  setErrors({});
                  setProblem('');
                }}
                options={complete.map((l) => ({ value: l, label: `${nameOf(l)} translation` }))}
                error={errors.lang}
              />
              <Notice>
                The {from} text becomes the {from} translation. Translations into the other languages are marked outdated until someone checks them against
                the new original.
              </Notice>
            </>
          ) : null}
        </div>
      </fieldset>
      {dirty ? <Notice kind="warn">Save your changes first.</Notice> : null}
      {problem ? <Notice kind="error">{problem}</Notice> : null}
      <div className="row row--end">
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="btn btn--primary" disabled={dirty || busy || !lang}>
          {busy ? 'Changing…' : 'Change the original language'}
        </button>
      </div>
    </form>
  );
}
