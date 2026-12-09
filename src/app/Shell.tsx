import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from './I18n';
import { ShellCtx, type ShellApi } from './ShellContext';
import { Header } from '../components/Header';
import { Footer } from '../components/Footer';
import { MobileMenu } from '../components/MobileMenu';
import { ActionBar } from '../components/ActionBar';
import { SuggestBar } from '../components/SuggestBar';
import { FormDialog, loadEnquiryForm, type FormDialogHandle } from '../components/SupportDialog';
import { useMotionShell } from '../motion/useMotionShell';
import { useFitHyphens } from '../lib/fitHyphens';

export function Shell({ children, pageKey }: { children: ReactNode; pageKey: number }) {
  const { s } = useI18n();
  const [menu, setMenu] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const dialog = useRef<FormDialogHandle>(null);
  const main = useRef<HTMLElement>(null);

  useEffect(() => setHydrated(true), []);
  // The dialogs' form loads at the first gesture, when the browser is idle: not before (it isn't needed to show
  // the page), and normally done before anyone opens a dialog.
  useEffect(() => {
    const gestures = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'scroll'] as const;
    const go = () => {
      gestures.forEach((g) => window.removeEventListener(g, go));
      const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 200));
      idle(() => void loadEnquiryForm());
    };
    gestures.forEach((g) => window.addEventListener(g, go, { passive: true }));
    return () => gestures.forEach((g) => window.removeEventListener(g, go));
  }, []);
  useEffect(() => setMenu(false), [pageKey]);
  useFitHyphens(pageKey); // before the motion code splits headings into lines
  useMotionShell(main, pageKey);

  const closeMenu = useCallback(() => setMenu(false), []);
  const api = useMemo<ShellApi>(
    () => ({
      openSupport: () => {
        if (!dialog.current) return false;
        dialog.current.open({ kind: 'support', title: s.forms.titles.support, lead: s.forms.titles.supportLead });
        return true;
      },
      openDialog: (req) => {
        if (!dialog.current) return false;
        dialog.current.open(req);
        return true;
      },
    }),
    [s],
  );

  return (
    <ShellCtx.Provider value={api}>
      <a className="skip-link" href="#main">
        {s.common.skip}
      </a>
      <Header menuOpen={menu} onMenu={() => setMenu((v) => !v)} />
      <MobileMenu open={menu} onClose={closeMenu} />
      <main id="main" ref={main} tabIndex={-1}>
        {children}
      </main>
      <Footer />
      <ActionBar />
      {hydrated && <SuggestBar />}
      <FormDialog ref={dialog} />
      <div className="page-sheet" aria-hidden="true">
        <div className="page-sheet__panel">
          <div className="page-sheet__line" />
        </div>
      </div>
      <div className="grain" aria-hidden="true" />
    </ShellCtx.Provider>
  );
}
