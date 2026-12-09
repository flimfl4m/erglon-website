import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../app/I18n';
import { fmt } from '../i18n';
import { IconArrow, IconClose } from './Icons';

export interface LightboxImage {
  src: string;
  alt: string;
  w: number;
  h: number;
}

/** Keyboard-operable image viewer (a modal dialog): arrows move, Escape closes, focus returns to the thumbnail. */
export function Lightbox({ images, start, onClose }: { images: LightboxImage[]; start: number; onClose: () => void }) {
  const { s } = useI18n();
  const dlg = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const [i, setI] = useState(start);
  const n = images.length;

  useEffect(() => {
    opener.current = document.activeElement;
    dlg.current?.showModal();
    const back = opener.current;
    return () => {
      if (back instanceof HTMLElement) back.focus();
    };
  }, []);

  const go = (d: number) => setI((x) => (x + d + n) % n);
  const img = images[i];

  return (
    // A click on the backdrop closes (Escape is the native keyboard equivalent); arrow keys page the gallery.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={dlg}
      className="dialog dialog--wide lightbox"
      aria-label={s.product.galleryLabel}
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') go(1);
        if (e.key === 'ArrowLeft') go(-1);
      }}
      onClick={(e) => {
        if (e.target === dlg.current) dlg.current?.close();
      }}
    >
      <div className="lightbox__bar">
        <p className="mono" aria-live="polite">
          {i + 1} / {n}
        </p>
        <button type="button" className="dialog__close" onClick={() => dlg.current?.close()} aria-label={s.common.actions.close}>
          <IconClose width={20} height={20} />
        </button>
      </div>
      <figure className="lightbox__stage plate">
        <img src={img.src} alt={img.alt} width={img.w} height={img.h} />
      </figure>
      {n > 1 && (
        <div className="lightbox__nav">
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => go(-1)} aria-label={s.product.galleryPrev}>
            <IconArrow width={18} height={18} style={{ transform: 'scaleX(-1)' }} />
          </button>
          <span className="sr-only">{fmt(s.product.galleryOpen, { n: i + 1, total: n })}</span>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => go(1)} aria-label={s.product.galleryNext}>
            <IconArrow width={18} height={18} />
          </button>
        </div>
      )}
    </dialog>
  );
}
