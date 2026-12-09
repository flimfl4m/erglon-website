// Keeping work when the session ends: a dialog to sign in again over the screen (its unsaved changes stay), and a
// keep-alive that renews the session while someone is working on unsaved changes.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { get, post, setCsrf } from './api';
import { errorText } from './messages';
import { hasUnsavedChanges } from './router';
import type { AdminUser } from './session';
import { Modal, Notice, TextField, toast } from './ui';

/**
 * Shown when a request answers 401 while someone is signed in. Signing in as the same user keeps the screen: the dialog
 * sets the new CSRF token, says so, and calls onDone(user, csrf) for the app to keep the user and close it. Another
 * account, or one that must change its password first, reloads the app instead (onDone is not called).
 */
export function ReauthDialog({ user, onDone, onSignOut }: { user: AdminUser; onDone: (user: AdminUser, csrf: string) => void; onSignOut: () => void }) {
  const [email, setEmail] = useState(user.email);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);

  // The email is filled in already: start in the password field.
  useEffect(() => {
    passwordRef.current?.focus();
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!email || !password) return;
    setBusy(true);
    setError('');
    try {
      const r = await post<{ user: AdminUser; csrf: string }>('session', { action: 'login', email, password });
      if (r.user.id !== user.id || r.user.mustChangePassword) {
        window.location.reload();
        return;
      }
      setCsrf(r.csrf);
      toast('Signed in again. Repeat your last action if it didn’t finish.');
      onDone(r.user, r.csrf);
    } catch (err) {
      setError(errorText(err));
      setPassword('');
      passwordRef.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open title="Sign in again" onClose={() => undefined} dismissible={false}>
      <form className="stack" onSubmit={submit} noValidate>
        <p>Your session ended (30 minutes without activity, or 12 hours in total). Sign in to continue: your unsaved changes are still on this screen.</p>
        {error ? <Notice kind="error">{error}</Notice> : null}
        <TextField label="Email" type="email" value={email} onChange={setEmail} required autoComplete="username" />
        <TextField label="Password" type="password" value={password} onChange={setPassword} required autoComplete="current-password" inputRef={passwordRef} />
        <div className="row row--end">
          <button type="button" className="btn" onClick={onSignOut} disabled={busy}>
            Sign out
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy || !email || !password}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

const PING_EVERY_MS = 4 * 60 * 1000;
const ACTIVE_WITHIN_MS = 5 * 60 * 1000;

/**
 * While someone has unsaved changes and has typed or clicked in the last 5 minutes, ask the server who is signed in
 * every 4 minutes: that renews the session's 30-minute idle limit. If the session has ended anyway (the 12-hour
 * limit, a sign-out elsewhere), say so now through the same event a 401 sends, before more work is typed.
 */
export function useKeepAlive(): void {
  useEffect(() => {
    let lastInput = 0;
    const mark = () => {
      lastInput = Date.now();
    };
    window.addEventListener('keydown', mark, true);
    window.addEventListener('pointerdown', mark, true);
    const timer = window.setInterval(() => {
      if (!hasUnsavedChanges() || Date.now() - lastInput > ACTIVE_WITHIN_MS) return;
      get<{ user: AdminUser | null }>('session')
        .then((s) => {
          if (s.user === null) window.dispatchEvent(new CustomEvent('admin:unauthorized'));
        })
        .catch(() => undefined);
    }, PING_EVERY_MS);
    return () => {
      window.removeEventListener('keydown', mark, true);
      window.removeEventListener('pointerdown', mark, true);
      window.clearInterval(timer);
    };
  }, []);
}
