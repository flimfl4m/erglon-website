// "Insert picture" on the Details tab: choose one of the post's pictures and describe it. The Details tab then writes
// the line ![description](image:<id>) after the caret's line (insertPicture in draft.ts).
import { useId, useRef, useState, type FormEvent } from 'react';
import { LANG_NAMES } from '../messages';
import type { NewsImage } from '../types';
import { Modal, TextField } from '../ui';
import { cleanAlt } from './draft';

const ALT_MAX = 300;

interface Props {
  open: boolean;
  onClose: () => void;
  /** The post's pictures, as saved. */
  images: NewsImage[];
  /** The post's original language: the description is written in it. */
  source: string;
  /** The picture chosen and its description, cleaned for a picture line. */
  onInsert: (id: number, alt: string) => void;
  /** Close the dialog and open the Pictures tab. */
  onGoPictures: () => void;
}

export function InsertPicture({ open, onClose, images, source, onInsert, onGoPictures }: Props) {
  return (
    <Modal open={open} title="Insert a picture" onClose={onClose} wide>
      {/* Rendered only while the dialog is open, so every opening starts afresh. */}
      <Choice images={images} source={source} onInsert={onInsert} onClose={onClose} onGoPictures={onGoPictures} />
    </Modal>
  );
}

function Choice({ images, source, onInsert, onClose, onGoPictures }: Omit<Props, 'open'>) {
  const group = useId();
  const [chosen, setChosen] = useState<number | null>(images[0]?.id ?? null);
  const [alt, setAlt] = useState('');
  const [error, setError] = useState('');
  const altRef = useRef<HTMLInputElement>(null);

  if (images.length === 0) {
    return (
      <>
        <p>This post has no pictures yet. Add them on the Pictures tab, then insert them in the text from here.</p>
        <div className="row row--end">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn--primary" onClick={onGoPictures}>
            Go to Pictures
          </button>
        </div>
      </>
    );
  }

  function insert(e: FormEvent) {
    e.preventDefault();
    const text = cleanAlt(alt);
    if (text === '' || [...text].length > ALT_MAX) {
      setError(text === '' ? 'Describe the picture.' : `Keep the description to ${ALT_MAX} characters.`);
      altRef.current?.focus();
      return;
    }
    if (chosen !== null) onInsert(chosen, text);
  }

  return (
    // noValidate: the description's error is shown under it, in the admin's words, not in a browser bubble.
    <form className="stack" onSubmit={insert} noValidate>
      <fieldset className="fieldset">
        <legend>Picture</legend>
        <div className="pic-grid">
          {images.map((img) => (
            <label key={img.id} className="pic-choice">
              <input type="radio" name={group} checked={chosen === img.id} onChange={() => setChosen(img.id)} />
              <img src={img.src} alt="" loading="lazy" decoding="async" />
              <span className="pic-choice__text">
                Picture {img.id}
                <span className="mono">
                  {img.width} × {img.height}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <TextField
        label="Description (alt text)"
        value={alt}
        onChange={(v) => {
          setAlt(v);
          setError('');
        }}
        required
        max={ALT_MAX}
        lang={source}
        error={error || undefined}
        hint={`Describe the picture for people who can’t see it. Written in ${LANG_NAMES[source] ?? source}.`}
        inputRef={altRef}
      />
      <div className="row row--end">
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="btn btn--primary">
          Insert
        </button>
      </div>
    </form>
  );
}
