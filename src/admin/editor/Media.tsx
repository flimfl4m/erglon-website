// Media tab (10.2): upload (with progress), reorder, primary image, alt text.
import { useEffect, useRef, useState } from 'react';
import { post, upload } from '../api';
import { errorText, fieldErrors } from '../messages';
import type { ProductImage } from '../types';
import { Badge, confirmDialog, Notice, publishNote, toast } from '../ui';
import { DropZone, IMAGE_ACCEPT, imageProblem, UploadJobs, useUploadQueue } from './Uploader';

interface Props {
  productId: number;
  productName: string;
  images: ProductImage[];
  revision: number;
  onChange: (images: ProductImage[], revision: number) => void;
  onDirty: (dirty: boolean) => void;
}

interface UploadAnswer {
  image: ProductImage;
  revision: number;
  publish: unknown;
}

/** The saved main image: the one marked, else the first. */
const primaryOf = (images: ProductImage[]) => images.find((i) => i.is_primary)?.id ?? images[0]?.id ?? 0;

/** The images as saved now, in the order and with the descriptions still being edited here; new images go last. */
function merge(list: ProductImage[], images: ProductImage[]): ProductImage[] {
  const fresh = new Map(images.map((i) => [i.id, i]));
  const kept = list.filter((i) => fresh.has(i.id)).map((i) => ({ ...fresh.get(i.id)!, alt: i.alt }));
  const known = new Set(list.map((i) => i.id));
  return [...kept, ...images.filter((i) => !known.has(i.id))];
}

export function Media({ productId, productName, images, revision, onChange, onDirty }: Props) {
  const [list, setList] = useState(images);
  const [primary, setPrimary] = useState(() => primaryOf(images));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const rev = useRef(revision);
  useEffect(() => {
    rev.current = revision;
  }, [revision]);
  // The saved images, also between an answer and the next render, so uploads finishing in a row all add up.
  const saved = useRef(images);
  useEffect(() => {
    saved.current = images;
  }, [images]);

  // New images from the server (an upload, a save, a removal) merge in without losing unsaved order or descriptions.
  // Done while rendering, so no render shows the new images with the old list.
  const [seen, setSeen] = useState(images);
  if (seen !== images) {
    setSeen(images);
    setList(merge(list, images));
    if (!images.some((i) => i.id === primary)) setPrimary(primaryOf(images));
  }

  const dirty = list.map((i) => `${i.id}:${i.alt}`).join('|') !== images.map((i) => `${i.id}:${i.alt}`).join('|') || primary !== primaryOf(images);
  // Block bodies: what onDirty returns must not become a clean-up. Once the tab closes, nothing here is unsaved.
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(
    () => () => {
      onDirty(false);
    },
    [onDirty],
  );

  // One file at a time: each upload sends the revision the previous one returned.
  const queue = useUploadQueue<UploadAnswer>({
    check: imageProblem,
    send: (file, onProgress) => {
      const form = new FormData();
      form.append('action', 'upload_image');
      form.append('product_id', String(productId));
      form.append('revision', String(rev.current));
      form.append('alt', productName);
      form.append('file', file, 'upload');
      return upload<UploadAnswer>('media', form, onProgress);
    },
    onDone: (r) => {
      publishNote(r.publish);
      rev.current = r.revision;
      saved.current = [...saved.current, r.image];
      onChange(saved.current, r.revision);
    },
  });

  async function save() {
    const missing = list.find((i) => !i.alt.trim());
    if (missing) {
      setErrors({ [`alt.${missing.id}`]: 'Describe the image for people who can’t see it.' });
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      const r = await post<{ images: ProductImage[]; revision: number; publish: unknown }>('media', {
        action: 'images',
        product_id: productId,
        revision: rev.current,
        order: list.map((i) => i.id),
        primary,
        alts: Object.fromEntries(list.map((i) => [String(i.id), i.alt])),
      });
      publishNote(r.publish);
      rev.current = r.revision;
      saved.current = r.images;
      // Everything here was sent: the answer, with the descriptions as stored (trimmed), is the new state.
      setList(r.images);
      setPrimary(primaryOf(r.images));
      onChange(r.images, r.revision);
      toast('Images saved.');
    } catch (e) {
      setErrors(fieldErrors(e));
      toast(errorText(e), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function remove(img: ProductImage) {
    if (!(await confirmDialog({ title: 'Remove this image?', body: <p>It is removed from the product and from the website.</p>, confirm: 'Remove image', danger: true }))) return;
    try {
      const r = await post<{ images: ProductImage[]; revision: number; publish: unknown }>('media', { action: 'delete_image', id: img.id, revision: rev.current });
      publishNote(r.publish);
      rev.current = r.revision;
      saved.current = r.images;
      onChange(r.images, r.revision);
      toast('Image removed.');
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  function move(i: number, d: -1 | 1) {
    const next = [...list];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setList(next);
  }

  return (
    <div className="stack">
      <section className="panel stack" aria-labelledby="m-up">
        <h2 id="m-up">Add images</h2>
        <DropZone accept={IMAGE_ACCEPT} multiple onFiles={queue.add} buttonLabel="Choose images">
          <p>Drop JPEG, PNG or WebP images here, up to 8 MB each.</p>
          <p className="muted">The website makes three sizes of each image and removes camera data (such as location) from it.</p>
        </DropZone>
        <UploadJobs jobs={queue.jobs} onClear={queue.clear} />
      </section>

      <section className="panel stack" aria-labelledby="m-list">
        <div className="panel__head" style={{ marginBottom: 0 }}>
          <h2 id="m-list">Images ({list.length})</h2>
          <button type="button" className="btn btn--primary" onClick={save} disabled={!dirty || saving}>
            {saving ? 'Saving…' : 'Save order and descriptions'}
          </button>
        </div>
        {!list.length ? <Notice kind="warn">This product has no image yet. Cards and the page show a placeholder until you add one.</Notice> : null}
        <ul className="media-list">
          {list.map((img, i) => (
            <li key={img.id} className={`media-item ${primary === img.id ? 'is-primary' : ''}`}>
              <a href={img.large} target="_blank" rel="noopener">
                <img src={img.src} alt="" width={120} height={90} loading="lazy" />
                <span className="sr-only">Open image {i + 1} full size</span>
              </a>
              <div className="stack" style={{ gap: 8 }}>
                <div className="field">
                  <label className="field__label" htmlFor={`alt-${img.id}`}>
                    Description (alt text) <span className="mono">{img.width} × {img.height}</span>
                  </label>
                  <input
                    id={`alt-${img.id}`}
                    className="input"
                    value={img.alt}
                    maxLength={300}
                    aria-invalid={errors[`alt.${img.id}`] ? true : undefined}
                    onChange={(e) => setList(list.map((x) => (x.id === img.id ? { ...x, alt: e.target.value } : x)))}
                  />
                  {errors[`alt.${img.id}`] ? <span className="field__error">{errors[`alt.${img.id}`]}</span> : null}
                </div>
                <div className="row">
                  <label className="check">
                    <input type="radio" name="primary" checked={primary === img.id} onChange={() => setPrimary(img.id)} />
                    Main image (cards, top of the page, link previews)
                  </label>
                  {img.origin === 'seed' ? <Badge kind="draft">From the old site</Badge> : null}
                </div>
              </div>
              <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                <button type="button" className="btn btn--sm" aria-label={`Move image ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                  ↑ Up
                </button>
                <button type="button" className="btn btn--sm" aria-label={`Move image ${i + 1} down`} disabled={i === list.length - 1} onClick={() => move(i, 1)}>
                  ↓ Down
                </button>
                <button type="button" className="btn btn--sm btn--danger" onClick={() => remove(img)} aria-label={`Remove image ${i + 1}`}>
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
        <p className="field__hint">The main image comes first on the page; the others follow in this order in the gallery.</p>
      </section>
    </div>
  );
}
