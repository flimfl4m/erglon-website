import { forwardRef, lazy, Suspense, useImperativeHandle, useRef, useState } from 'react';
import { useI18n } from '../app/I18n';
import type { FormKind } from './EnquiryForm';
import { IconClose } from './Icons';

// The form comes with the first dialog (or with a page that has a form of its own), not with every page: the shell
// starts loading it at the visitor's first gesture (Shell.tsx), so it is normally there by the time a dialog opens.
export const loadEnquiryForm = () => import('./EnquiryForm');
const EnquiryForm = lazy(() => loadEnquiryForm().then((m) => ({ default: m.EnquiryForm })));

export interface DialogRequest {
  kind: FormKind;
  title: string;
  lead?: string;
  extra?: Record<string, string>;
}

export interface FormDialogHandle {
  open: (req: DialogRequest) => void;
}

/** One modal for short forms: engineering support, documentation requests. */
export const FormDialog = forwardRef<FormDialogHandle>(function FormDialog(_props, ref) {
  const { s } = useI18n();
  const dlg = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [req, setReq] = useState<DialogRequest | null>(null);
  const [n, setN] = useState(0);

  useImperativeHandle(ref, () => ({
    open(r) {
      opener.current = document.activeElement as HTMLElement | null;
      setReq(r);
      setN((x) => x + 1);
      requestAnimationFrame(() => {
        if (dlg.current && !dlg.current.open) dlg.current.showModal();
        dlg.current?.querySelector<HTMLElement>('input, select, textarea')?.focus();
      });
    },
  }));

  const close = () => {
    dlg.current?.close();
  };

  return (
    // A click on the backdrop closes; Escape (native to <dialog>) is the keyboard equivalent.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events
    <dialog
      ref={dlg}
      className="dialog"
      aria-labelledby="form-dialog-title"
      onClose={() => opener.current?.focus?.()}
      onClick={(e) => {
        if (e.target === dlg.current) close();
      }}
    >
      {req && (
        <>
          <div className="dialog__head">
            <div>
              <h2 id="form-dialog-title" className="display-3">
                {req.title}
              </h2>
              {req.lead && (
                <p className="muted" style={{ marginTop: 10 }}>
                  {req.lead}
                </p>
              )}
            </div>
            <button type="button" className="dialog__close" onClick={close} aria-label={s.common.actions.close}>
              <IconClose width={20} height={20} />
            </button>
          </div>
          <div className="dialog__body">
            <Suspense fallback={<p className="muted">{s.common.loading}</p>}>
              <EnquiryForm key={n} kind={req.kind} extra={req.extra} idPrefix={`dlg${n}`} focusOnMount />
            </Suspense>
          </div>
        </>
      )}
    </dialog>
  );
});
