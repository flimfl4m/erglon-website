// Setup (first owner), sign in, forgot password, reset from the emailed link, change password.
import { useState, type FormEvent, type ReactNode } from 'react';
import { post } from '../api';
import { errorText, fieldErrors } from '../messages';
import { navigate } from '../router';
import type { AdminUser } from '../session';
import { Notice, PageHead, TextField, toast } from '../ui';

interface LoginAnswer {
  user: AdminUser;
  csrf: string;
}

function AuthCard({ title, children, onSubmit }: { title: string; children: ReactNode; onSubmit: (e: FormEvent) => void }) {
  return (
    <div className="auth">
      <form className="auth__card" onSubmit={onSubmit} noValidate>
        <span className="auth__brand" aria-hidden="true">
          ERGLON
        </span>
        <h1>{title}</h1>
        {children}
      </form>
    </div>
  );
}

export function Setup({ onDone }: { onDone: (u: AdminUser, csrf: string) => void }) {
  const [token, setToken] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  document.title = 'Set up | ERGLON admin';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setErrors({});
    try {
      const r = await post<LoginAnswer>('setup', { token: token.trim(), name, email, password });
      onDone(r.user, r.csrf);
      navigate('/', { replace: true, force: true });
      toast('Welcome. Your owner account is ready.');
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Set up the admin" onSubmit={submit}>
      <p className="muted">
        No admin account exists yet. The setup token is in the file <code>private/state/setup-token.txt</code> on the web server: open it with the hosting
        company’s file manager or FTP and paste its contents here. The file is deleted once the first owner is created.
      </p>
      {error ? <Notice kind="error">{error}</Notice> : null}
      <TextField label="Setup token" value={token} onChange={setToken} required error={errors.token} autoComplete="off" />
      <TextField label="Your name" value={name} onChange={setName} required error={errors.name} autoComplete="name" />
      <TextField label="Email" type="email" value={email} onChange={setEmail} required error={errors.email} autoComplete="email" />
      <TextField
        label="Password"
        type="password"
        value={password}
        onChange={setPassword}
        required
        error={errors.password}
        hint="At least 12 characters. A short sentence is easy to remember and hard to guess."
        autoComplete="new-password"
      />
      <button type="submit" className="btn btn--primary" disabled={busy}>
        {busy ? 'Creating…' : 'Create owner account'}
      </button>
    </AuthCard>
  );
}

export function SignIn({ onDone, expired }: { onDone: (u: AdminUser, csrf: string) => void; expired: boolean }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  document.title = 'Sign in | ERGLON admin';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await post<LoginAnswer>('session', { action: 'login', email, password });
      onDone(r.user, r.csrf);
    } catch (err) {
      setError(errorText(err));
      setPassword('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Sign in" onSubmit={submit}>
      {expired ? <Notice kind="warn">Your session has ended. Sign in again to continue.</Notice> : null}
      {error ? <Notice kind="error">{error}</Notice> : null}
      <TextField label="Email" type="email" value={email} onChange={setEmail} required autoComplete="username" />
      <TextField label="Password" type="password" value={password} onChange={setPassword} required autoComplete="current-password" />
      <button type="submit" className="btn btn--primary" disabled={busy || !email || !password}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
      <a href="#/forgot">Forgot your password?</a>
    </AuthCard>
  );
}

export function Forgot() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  document.title = 'Forgot password | ERGLON admin';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('password', { action: 'forgot', email });
      setSent(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Forgot password" onSubmit={submit}>
      {sent ? (
        <Notice kind="ok">If an admin account uses that address, we have emailed it a link to choose a new password. The link works once, for 30 minutes.</Notice>
      ) : (
        <>
          <p className="muted">Enter your admin email address. We’ll email you a link to choose a new password.</p>
          {error ? <Notice kind="error">{error}</Notice> : null}
          <TextField label="Email" type="email" value={email} onChange={setEmail} required autoComplete="username" />
          <button type="submit" className="btn btn--primary" disabled={busy || !email}>
            {busy ? 'Sending…' : 'Email me a link'}
          </button>
        </>
      )}
      <a href="#/">Back to sign in</a>
    </AuthCard>
  );
}

export function Reset({ token }: { token: string }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  document.title = 'Choose a new password | ERGLON admin';

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== again) {
      setErrors({ again: 'The two passwords are different.' });
      return;
    }
    setBusy(true);
    setError('');
    setErrors({});
    try {
      await post('password', { action: 'reset', token, password });
      toast('Your password has been changed. Sign in with it now.');
      navigate('/', { replace: true, force: true });
    } catch (err) {
      const f = fieldErrors(err);
      setErrors(f);
      setError(f.token ?? errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Choose a new password" onSubmit={submit}>
      {error ? <Notice kind="error">{error}</Notice> : null}
      <TextField label="New password" type="password" value={password} onChange={setPassword} required error={errors.password} hint="At least 12 characters." autoComplete="new-password" />
      <TextField label="New password again" type="password" value={again} onChange={setAgain} required error={errors.again} autoComplete="new-password" />
      <button type="submit" className="btn btn--primary" disabled={busy}>
        {busy ? 'Saving…' : 'Save new password'}
      </button>
      <a href="#/">Back to sign in</a>
    </AuthCard>
  );
}

export function ChangePassword({ user, forced, onDone }: { user: AdminUser; forced?: boolean; onDone?: () => void }) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== again) {
      setErrors({ again: 'The two passwords are different.' });
      return;
    }
    setBusy(true);
    setError('');
    setErrors({});
    try {
      await post('password', { action: 'change', current, password });
      setCurrent('');
      setPassword('');
      setAgain('');
      toast('Your password has been changed. Other devices have been signed out.');
      onDone?.();
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const form = (
    <form className="stack" onSubmit={submit} noValidate style={{ maxWidth: 440 }}>
      {forced ? <Notice kind="warn">You signed in with a temporary password. Choose your own password to continue.</Notice> : null}
      {error ? <Notice kind="error">{error}</Notice> : null}
      <input type="email" value={user.email} autoComplete="username" readOnly hidden />
      <TextField label={forced ? 'Temporary password' : 'Current password'} type="password" value={current} onChange={setCurrent} required error={errors.current} autoComplete="current-password" />
      <TextField label="New password" type="password" value={password} onChange={setPassword} required error={errors.password} hint="At least 12 characters, and not your email address." autoComplete="new-password" />
      <TextField label="New password again" type="password" value={again} onChange={setAgain} required error={errors.again} autoComplete="new-password" />
      <div className="row">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? 'Saving…' : 'Change password'}
        </button>
      </div>
    </form>
  );
  if (forced) {
    return (
      <>
        <span className="auth__brand" aria-hidden="true">
          ERGLON
        </span>
        <h1>Choose your password</h1>
        {form}
      </>
    );
  }
  return (
    <>
      <PageHead title="Change password" kicker={user.email} />
      <div className="panel">{form}</div>
    </>
  );
}
