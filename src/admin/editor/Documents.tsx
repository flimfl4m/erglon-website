// Documents tab (10.2): title, kind, access. "Public download" needs a PDF; "On request" needs none.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { post, upload } from '../api';
import { errorText, fieldErrors, formatBytes } from '../messages';
import type { ProductDoc } from '../types';
import { Badge, confirmDialog, Field, ProgressBar, publishNote, SelectField, TextField, toast } from '../ui';

export const KINDS: { value: ProductDoc['kind']; label: string }[] = [
  { value: 'datasheet', label: 'Datasheet' },
  { value: 'manual', label: 'Manual' },
  { value: 'software', label: 'Software' },
  { value: 'catalog', label: 'Catalogue' },
  { value: 'other', label: 'Other' },
];
const MAX = 25 * 1024 * 1024;

interface Props {
  productId: number | null;
  documents: ProductDoc[];
  revision: number | null;
  onChange: (docs: ProductDoc[], revision: number | null) => void;
  /** Whether a form here holds a title, choice or file that isn't saved yet. */
  onDirty?: (dirty: boolean) => void;
}

function pdfProblem(f: File | null): string {
  if (!f) return '';
  if (f.type && f.type !== 'application/pdf') return 'Use a PDF file.';
  if (f.size > MAX) return `Too large (${formatBytes(f.size)}). The limit is 25 MB.`;
  return '';
}

export function Documents({ productId, documents, revision, onChange, onDirty }: Props) {
  const rev = useRef(revision);
  useEffect(() => {
    rev.current = revision;
  }, [revision]);
  const [editing, setEditing] = useState<number | null>(null);
  const [addDirty, setAddDirty] = useState(false);
  const [editDirty, setEditDirty] = useState(false);
  const dirty = addDirty || editDirty;
  // Block bodies: what onDirty returns must not become a clean-up. Once the tab closes, nothing here is unsaved.
  useEffect(() => {
    onDirty?.(dirty);
  }, [dirty, onDirty]);
  useEffect(
    () => () => {
      onDirty?.(false);
    },
    [onDirty],
  );

  async function reorder(i: number, d: -1 | 1) {
    const next = [...documents];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    try {
      const r = await post<{ revision: number | null; publish: unknown }>('media', { action: 'docs_order', product_id: productId ?? '', revision: rev.current, order: next.map((x) => x.id) });
      publishNote(r.publish);
      onChange(next, r.revision);
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  async function remove(doc: ProductDoc) {
    if (!(await confirmDialog({ title: `Remove “${doc.title}”?`, body: <p>It disappears from the website. An uploaded PDF is deleted too.</p>, confirm: 'Remove document', danger: true }))) return;
    try {
      const r = await post<{ revision: number | null; publish: unknown }>('media', { action: 'delete_doc', id: doc.id, revision: rev.current });
      publishNote(r.publish);
      onChange(
        documents.filter((x) => x.id !== doc.id),
        r.revision,
      );
      toast('Document removed.');
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  return (
    <div className="stack">
      <section className="panel stack" aria-labelledby="doc-list">
        <h2 id="doc-list">Documents ({documents.length})</h2>
        <p className="muted">
          A <strong>public download</strong> is a PDF anyone can open. <strong>On request</strong> shows the document’s name with a “Request” button: the visitor
          fills in a short form and the request arrives in Enquiries.
        </p>
        {documents.length ? (
          <ul className="media-list">
            {documents.map((d, i) =>
              editing === d.id ? (
                <li key={d.id} className="media-item" style={{ gridTemplateColumns: '1fr' }}>
                  <DocForm
                    productId={productId}
                    doc={d}
                    revision={rev.current}
                    onDirty={setEditDirty}
                    onCancel={() => setEditing(null)}
                    onSaved={(doc, r) => {
                      onChange(
                        documents.map((x) => (x.id === doc.id ? doc : x)),
                        r,
                      );
                      setEditing(null);
                    }}
                  />
                </li>
              ) : (
                <li key={d.id} className="media-item" style={{ gridTemplateColumns: '1fr auto' }}>
                  <div className="stack" style={{ gap: 6 }}>
                    <strong style={{ color: 'var(--color-white)' }}>{d.title}</strong>
                    <div className="row">
                      <Badge kind="draft">{KINDS.find((k) => k.value === d.kind)?.label ?? d.kind}</Badge>
                      {d.access === 'public' ? <Badge kind="live">Public download</Badge> : <Badge kind="new">On request</Badge>}
                      {d.file_path ? (
                        <a href={d.file_path} target="_blank" rel="noopener">
                          Open PDF ({formatBytes(d.file_bytes)})
                        </a>
                      ) : (
                        <span className="muted">No file</span>
                      )}
                    </div>
                  </div>
                  <div className="row">
                    <button type="button" className="btn btn--sm btn--icon" aria-label={`Move ${d.title} up`} disabled={i === 0} onClick={() => reorder(i, -1)}>
                      ↑
                    </button>
                    <button type="button" className="btn btn--sm btn--icon" aria-label={`Move ${d.title} down`} disabled={i === documents.length - 1} onClick={() => reorder(i, 1)}>
                      ↓
                    </button>
                    <button type="button" className="btn btn--sm" onClick={() => setEditing(d.id)} aria-label={`Edit ${d.title}`}>
                      Edit
                    </button>
                    <button type="button" className="btn btn--sm btn--danger" onClick={() => remove(d)} aria-label={`Remove ${d.title}`}>
                      Remove
                    </button>
                  </div>
                </li>
              ),
            )}
          </ul>
        ) : (
          <p className="muted">No documents yet.</p>
        )}
      </section>
      <section className="panel stack" aria-labelledby="doc-add">
        <h2 id="doc-add">Add a document</h2>
        <DocForm productId={productId} doc={null} revision={rev.current} onDirty={setAddDirty} onSaved={(doc, r) => onChange([...documents, doc], r)} />
      </section>
    </div>
  );
}

function DocForm({
  productId,
  doc,
  revision,
  onDirty,
  onSaved,
  onCancel,
}: {
  productId: number | null;
  doc: ProductDoc | null;
  revision: number | null;
  onDirty: (dirty: boolean) => void;
  onSaved: (doc: ProductDoc, revision: number | null) => void;
  onCancel?: () => void;
}) {
  const [title, setTitle] = useState(doc?.title ?? '');
  const [kind, setKind] = useState<ProductDoc['kind']>(doc?.kind ?? 'datasheet');
  const [access, setAccess] = useState<ProductDoc['access']>(doc?.access ?? 'request');
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const fileRef = useRef<HTMLInputElement>(null);
  // A document being edited: anything changed. A new one: a title or a file (its kind and access stay chosen for
  // the next document, so they alone are no unsaved work).
  const dirty = doc ? title !== doc.title || kind !== doc.kind || access !== doc.access || file !== null : title.trim() !== '' || file !== null;
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(
    () => () => {
      onDirty(false);
    },
    [onDirty],
  );

  async function submit(e: FormEvent) {
    e.preventDefault();
    const fp = pdfProblem(file);
    const errs: Record<string, string> = {};
    if (!title.trim()) errs.title = 'Give the document a title.';
    if (fp) errs.file = fp;
    if (access === 'public' && !file && !doc?.file_path) errs.file = 'A public download needs a PDF file.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    try {
      let saved: ProductDoc;
      let rev: number | null = revision;
      if (!doc) {
        const form = new FormData();
        form.append('action', 'add_doc');
        form.append('product_id', productId === null ? '' : String(productId));
        if (revision !== null) form.append('revision', String(revision));
        form.append('title', title);
        form.append('kind', kind);
        form.append('access', access);
        if (file) form.append('file', file, 'upload.pdf');
        setProgress(0);
        const r = await upload<{ document: ProductDoc; revision: number | null; publish: unknown }>('media', form, setProgress);
        publishNote(r.publish);
        saved = r.document;
        rev = r.revision;
        setTitle('');
        setFile(null);
        if (fileRef.current) fileRef.current.value = '';
      } else {
        if (file) {
          const form = new FormData();
          form.append('action', 'replace_doc_file');
          form.append('id', String(doc.id));
          if (revision !== null) form.append('revision', String(revision));
          form.append('file', file, 'upload.pdf');
          setProgress(0);
          const r = await upload<{ revision: number | null }>('media', form, setProgress);
          rev = r.revision;
        }
        const r = await post<{ document: ProductDoc; revision: number | null; publish: unknown }>('media', { action: 'save_doc', id: doc.id, revision: rev, title, kind, access });
        publishNote(r.publish);
        saved = r.document;
        rev = r.revision;
      }
      toast(doc ? 'Document saved.' : 'Document added.');
      onSaved(saved, rev);
    } catch (err) {
      setErrors(fieldErrors(err));
      toast(errorText(err), 'error');
    } finally {
      setProgress(null);
    }
  }

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <div className="form-grid">
        <TextField label="Title" value={title} onChange={setTitle} required max={190} error={errors.title} />
        <SelectField label="Kind" value={kind} onChange={setKind} options={KINDS} error={errors.kind} />
      </div>
      <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 0 }}>
        <legend className="field__label">Access</legend>
        <label className="check">
          <input type="radio" name={`access-${doc?.id ?? 'new'}`} checked={access === 'request'} onChange={() => setAccess('request')} />
          On request (visitors ask for it with a short form)
        </label>
        <label className="check">
          <input type="radio" name={`access-${doc?.id ?? 'new'}`} checked={access === 'public'} onChange={() => setAccess('public')} />
          Public download (needs a PDF)
        </label>
      </fieldset>
      <Field label={doc?.file_path ? 'Replace the PDF (optional)' : 'PDF file'} hint="PDF only, up to 25 MB." error={errors.file}>
        {({ id, describedBy, invalid }) => (
          <input
            ref={fileRef}
            id={id}
            type="file"
            accept="application/pdf,.pdf"
            className="input"
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        )}
      </Field>
      {progress !== null ? <ProgressBar value={progress} label="Uploading" /> : null}
      <div className="row">
        <button type="submit" className="btn btn--primary" disabled={progress !== null}>
          {doc ? 'Save document' : 'Add document'}
        </button>
        {onCancel ? (
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}
