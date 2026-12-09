// The Attachments tab of a news post: the documents listed under the post in every language. The files are the same
// everywhere and are never translated; their labels are, in the Translations tab.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { post as postJson, upload } from '../api';
import { errorText, fieldErrors, formatBytes, LANG_NAMES, message } from '../messages';
import type { NewsAttachment, NewsPost } from '../types';
import { Badge, confirmDialog, Field, Notice, ProgressBar, publishNote, TextField, toast } from '../ui';
import { ATTACHMENT_ACCEPT, attachmentProblem } from '../editor/Uploader';
import { useDirtyReport, useMediaChanges, type MediaAnswer, type MediaTabProps } from './Pictures';

const MAX_ATTACHMENTS = 30;
const LABEL_MAX = 190;

interface ListAnswer extends MediaAnswer {
  attachments: NewsAttachment[];
}

/** A change whose answer carries the post's new attachment list (see useMediaChanges). */
type ListChange = <T extends ListAnswer | null>(send: (revision: number) => Promise<T>) => Promise<T>;

/** A label as the server keeps it: one line, runs of spaces as one, trimmed. */
const clean = (s: string) => s.replace(/[ \t\r\n]+/g, ' ').trim();

/** "Label translated into 3 languages". */
function labelNote(a: NewsAttachment, source: string): string {
  const n = Object.entries(a.label_i18n).filter(([l, v]) => l !== source && typeof v === 'string' && v.trim() !== '').length;
  if (n === 0) return 'Label not translated yet';
  return `Label translated into ${n} ${n === 1 ? 'language' : 'languages'}`;
}

/** "Open DOCX (96 KB)". */
function openText(a: NewsAttachment): string {
  return `Open ${a.ext.toUpperCase()}${a.file_bytes ? ` (${formatBytes(a.file_bytes)})` : ''}`;
}

export function Attachments({ post, onChange, onDirty }: MediaTabProps) {
  const list = post.attachments;
  const source = post.source_lang;
  const send = useMediaChanges(post);
  const [editing, setEditing] = useState<number | null>(null);
  const [addDirty, setAddDirty] = useState(false);
  const [editDirty, setEditDirty] = useState(false);
  // Read out after a move, as the moved attachment's place isn't otherwise announced.
  const [said, setSaid] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  useDirtyReport(addDirty || editDirty, onDirty);

  // The newest list, ahead of the editor's: a change that waits in line builds on the one before it.
  const latest = useRef({ revision: post.revision, list });
  useEffect(() => {
    if (post.revision >= latest.current.revision) latest.current = { revision: post.revision, list };
  }, [post.revision, list]);
  const change: ListChange = (fn) =>
    send((revision) =>
      fn(revision).then((r) => {
        if (r) latest.current = { revision: r.revision, list: r.attachments };
        return r;
      }),
    );
  const saved = (r: ListAnswer) => onChange({ attachments: r.attachments, revision: r.revision });

  // After the next render the focus goes to the first of these that can take it, if it was lost (its control is
  // gone or became disabled) and the user hasn't moved it elsewhere.
  const refocus = useRef<string[]>([]);
  useEffect(() => {
    const ids = refocus.current;
    if (!ids.length) return;
    refocus.current = [];
    const now = document.activeElement;
    if (now && now !== document.body && !ids.includes(now.id)) return;
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el && !(el instanceof HTMLButtonElement && el.disabled)) {
        el.focus();
        return;
      }
    }
  });

  function move(id: number, by: -1 | 1) {
    const dir = by < 0 ? 'up' : 'down';
    change<ListAnswer | null>((revision) => {
      // From the newest list: an earlier move may have finished since the click.
      const order = latest.current.list.map((a) => a.id);
      const from = order.indexOf(id);
      const to = from + by;
      if (from < 0 || to < 0 || to >= order.length) return Promise.resolve(null);
      [order[from], order[to]] = [order[to], order[from]];
      return postJson<ListAnswer>('news-media', { action: 'attachments_order', post_id: post.id, revision, order });
    }).then(
      (r) => {
        if (!r) return;
        publishNote(r.publish);
        saved(r);
        setSaid(`Attachment moved ${dir} to place ${r.attachments.findIndex((a) => a.id === id) + 1} of ${r.attachments.length}.`);
        // At the top or the bottom the button pressed is disabled now: the other one keeps the focus on this row.
        refocus.current = [`news-att-${id}-${dir}`, `news-att-${id}-${by < 0 ? 'down' : 'up'}`];
      },
      (e) => toast(errorText(e, 'news'), 'error'),
    );
  }

  async function edit(id: number) {
    if (editing !== null && editDirty) {
      const discard = await confirmDialog({
        title: 'Discard the changes to the attachment you are editing?',
        body: <p>Its new label or file isn’t saved yet.</p>,
        confirm: 'Discard changes',
        danger: true,
      });
      if (!discard) return;
    }
    setEditing(id);
  }

  function closeForm(id: number) {
    refocus.current = [`news-att-${id}-edit`];
    setEditing(null);
  }

  async function remove(a: NewsAttachment) {
    const ok = await confirmDialog({
      title: `Remove “${a.label}”?`,
      body: (
        <>
          <p>It is removed from the post in every language.</p>
          {/* A file from the old website stays on the server, so a link to it keeps working. */}
          {a.linked && a.origin === 'upload' ? <p>The text also links to this file; that link will stop working.</p> : null}
        </>
      ),
      confirm: 'Remove attachment',
      danger: true,
    });
    if (!ok) return;
    try {
      const r = await change((revision) => postJson<ListAnswer>('news-media', { action: 'delete_attachment', id: a.id, post_id: post.id, revision }));
      publishNote(r.publish);
      saved(r);
      toast('Attachment removed.');
      // Its row is gone: the list's heading keeps the place, and reads the new count.
      heading.current?.focus();
    } catch (e) {
      toast(errorText(e, 'news'), 'error');
    }
  }

  return (
    <div className="stack">
      <section className="panel stack" aria-labelledby="news-att-list">
        <h2 id="news-att-list" ref={heading} tabIndex={-1}>
          Attachments ({list.length})
        </h2>
        <p className="muted">
          Documents to download, listed under the post in every language. Files are never translated: translate their labels in the Translations tab. Up to 30.
        </p>
        {list.length ? (
          <ul className="media-list">
            {list.map((a, i) =>
              editing === a.id ? (
                <li key={a.id} className="media-item media-item--form">
                  <AttachmentForm post={post} attachment={a} change={change} onSaved={saved} onClose={() => closeForm(a.id)} onDirty={setEditDirty} />
                </li>
              ) : (
                <li key={a.id} className="media-item media-item--file">
                  <div className="stack" style={{ gap: 6 }}>
                    <span className="media-item__title" lang={source}>
                      {a.label}
                    </span>
                    <span className="muted">{labelNote(a, source)}</span>
                    <div className="row">
                      <a href={a.file_path} target="_blank" rel="noopener">
                        {openText(a)}
                      </a>
                      {a.origin === 'seed' || a.linked ? (
                        <span className="badges">
                          {a.origin === 'seed' ? <Badge kind="draft">From the old website</Badge> : null}
                          {a.linked ? <Badge kind="draft">Also linked in the text</Badge> : null}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="row">
                    <button
                      type="button"
                      id={`news-att-${a.id}-up`}
                      className="btn btn--sm btn--icon"
                      aria-label={`Move attachment ${i + 1} up`}
                      disabled={i === 0}
                      onClick={() => move(a.id, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      id={`news-att-${a.id}-down`}
                      className="btn btn--sm btn--icon"
                      aria-label={`Move attachment ${i + 1} down`}
                      disabled={i === list.length - 1}
                      onClick={() => move(a.id, 1)}
                    >
                      ↓
                    </button>
                    <button type="button" id={`news-att-${a.id}-edit`} className="btn btn--sm" aria-label={`Edit attachment ${i + 1}`} onClick={() => void edit(a.id)}>
                      Edit
                    </button>
                    <button type="button" className="btn btn--sm btn--danger" aria-label={`Remove attachment ${i + 1}`} onClick={() => void remove(a)}>
                      Remove
                    </button>
                  </div>
                </li>
              ),
            )}
          </ul>
        ) : (
          <p className="muted">No attachments yet.</p>
        )}
        <p className="sr-only" aria-live="polite">
          {said}
        </p>
      </section>

      <section className="panel stack" aria-labelledby="news-att-add">
        <h2 id="news-att-add">Add an attachment</h2>
        {list.length >= MAX_ATTACHMENTS ? (
          <Notice>This post has 30 attachments, the most it can have. Remove one to add another.</Notice>
        ) : (
          <AttachmentForm post={post} attachment={null} change={change} onSaved={saved} onDirty={setAddDirty} />
        )}
      </section>
    </div>
  );
}

/** Add an attachment (a label and a file), or edit one: its label, and a new file if one is chosen. */
function AttachmentForm({
  post,
  attachment,
  change,
  onSaved,
  onClose,
  onDirty,
}: {
  post: NewsPost;
  /** The attachment to edit, or null to add one. */
  attachment: NewsAttachment | null;
  change: ListChange;
  onSaved: (r: ListAnswer) => void;
  onClose?: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const [label, setLabel] = useState(attachment?.label ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const labelInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  useDirtyReport(clean(label) !== (attachment?.label ?? '') || file !== null, onDirty);

  // The form for an attachment opens where its Edit button was: its label takes the focus.
  const isEdit = attachment !== null;
  useEffect(() => {
    if (isEdit) labelInput.current?.focus();
  }, [isEdit]);

  function clearFile() {
    setFile(null);
    if (fileInput.current) fileInput.current.value = '';
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (post.trashed) {
      toast(message('trashed'), 'error');
      return;
    }
    const text = clean(label);
    const errs: Record<string, string> = {};
    if (!text) errs.label = 'Give the attachment a label.';
    else if ([...text].length > LABEL_MAX) errs.label = message('too_long');
    const fileProblem = !attachment && post.attachments.length >= MAX_ATTACHMENTS ? message('too_many_attachments') : attachment && !file ? '' : attachmentProblem(file);
    if (fileProblem) errs.file = fileProblem;
    setErrors(errs);
    if (errs.label || errs.file) {
      (errs.label ? labelInput.current : fileInput.current)?.focus();
      return;
    }
    if (attachment && !file && text === attachment.label) {
      onClose?.();
      return;
    }
    setBusy(true);
    // The last republish result: one note, also when the label fails after the new file went in.
    let publish: unknown = null;
    try {
      if (!attachment) {
        if (!file) return;
        setProgress(0);
        const r = await change((revision) => {
          const form = new FormData();
          form.append('action', 'add_attachment');
          form.append('post_id', String(post.id));
          form.append('revision', String(revision));
          form.append('label', text);
          form.append('file', file, 'upload');
          return upload<ListAnswer>('news-media', form, setProgress);
        });
        publish = r.publish;
        onSaved(r);
        setLabel('');
        clearFile();
        toast('Attachment added.');
        return;
      }
      // The file first: the label is saved once the file is in place.
      if (file) {
        setProgress(0);
        const r = await change((revision) => {
          const form = new FormData();
          form.append('action', 'replace_attachment');
          form.append('id', String(attachment.id));
          form.append('post_id', String(post.id));
          form.append('revision', String(revision));
          form.append('file', file, 'upload');
          return upload<ListAnswer>('news-media', form, setProgress);
        });
        publish = r.publish;
        onSaved(r);
        clearFile();
        setProgress(null);
      }
      if (text !== attachment.label) {
        const r = await change((revision) =>
          postJson<ListAnswer>('news-media', { action: 'save_attachment', id: attachment.id, post_id: post.id, revision, label: text }),
        );
        publish = r.publish;
        onSaved(r);
      }
      toast('Attachment saved.');
      onClose?.();
    } catch (err) {
      setErrors(fieldErrors(err, 'news'));
      toast(errorText(err, 'news'), 'error');
    } finally {
      publishNote(publish);
      setBusy(false);
      setProgress(null);
    }
  }

  const now = attachment ? `Now a ${attachment.ext.toUpperCase()} file${attachment.file_bytes ? ` of ${formatBytes(attachment.file_bytes)}` : ''}. ` : '';
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <TextField
        label="Label"
        value={label}
        onChange={setLabel}
        required
        max={LABEL_MAX}
        lang={post.source_lang}
        hint={`The link text, written in ${LANG_NAMES[post.source_lang] ?? post.source_lang}. Translate it in the Translations tab.`}
        error={errors.label}
        inputRef={labelInput}
      />
      <Field label={attachment ? 'Replace the file (optional)' : 'File'} required={!attachment} hint={`${now}PDF, DOC or DOCX, up to 25 MB.`} error={errors.file}>
        {({ id, describedBy, invalid }) => (
          <input
            ref={fileInput}
            id={id}
            type="file"
            accept={ATTACHMENT_ACCEPT}
            className="input"
            required={!attachment}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        )}
      </Field>
      {progress !== null ? <ProgressBar value={progress} label="Uploading" /> : null}
      <div className="row">
        {/* Unavailable rather than disabled while it sends: the focus stays on it. */}
        <button type="submit" className="btn btn--primary" aria-disabled={busy || undefined}>
          {attachment ? 'Save attachment' : 'Add attachment'}
        </button>
        {onClose ? (
          <button type="button" className="btn" aria-disabled={busy || undefined} onClick={() => !busy && onClose()}>
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}
