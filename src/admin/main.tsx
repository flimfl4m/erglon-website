// The admin app: English only, hash-routed, talks only to /api/admin/.
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './admin.css';
import { get, post, setCsrf } from './api';
import { navigate, usePath } from './router';
import { SessionContext, type AdminUser } from './session';
import { ConfirmHost, Loading, Notice, ToastHost, toast } from './ui';
import { errorText } from './messages';
import { ReauthDialog, useKeepAlive } from './Reauth';
import { ChangePassword, Forgot, Reset, Setup, SignIn } from './screens/Auth';
import { Dashboard } from './screens/Dashboard';
import { Products } from './screens/Products';
import { ProductEditor } from './screens/ProductEditor';
import { Categories } from './screens/Categories';
import { NewsList } from './screens/News';
import { NewsEditor } from './screens/NewsEditor';
import { Enquiries, EnquiryDetail } from './screens/Enquiries';
import { Subscribers } from './screens/Subscribers';
import { Users } from './screens/Users';
import { Settings } from './screens/Settings';
import { Activity } from './screens/Activity';

interface SessionAnswer {
  user: AdminUser | null;
  csrf: string | null;
  setupRequired: boolean;
}

function NavLink({ href, label, current, count }: { href: string; label: string; current: boolean; count?: number }) {
  return (
    <li>
      <a href={`#${href}`} aria-current={current ? 'page' : undefined}>
        <span>{label}</span>
        {count ? (
          <span className="nav__count">
            {count}
            <span className="sr-only"> new</span>
          </span>
        ) : null}
      </a>
    </li>
  );
}

function Shell({ user, path, onSignOut }: { user: AdminUser; path: string; onSignOut: () => void }) {
  const [newEnquiries, setNewEnquiries] = useState(0);
  const isOwner = user.role === 'owner';
  // While someone is working on unsaved changes, the session doesn't run out under them.
  useKeepAlive();
  const refreshCounts = useCallback(() => {
    get<{ counts: { new: number } }>('enquiries', { status: 'new', per: 5 })
      .then((d) => setNewEnquiries(d.counts.new || 0))
      .catch(() => undefined);
  }, []);
  // Signing in again gives a new user object: the count that failed while signed out is asked for again.
  useEffect(refreshCounts, [refreshCounts, path, user]);

  const seg = path.split('/').filter(Boolean);
  let screen: React.ReactNode;
  switch (seg[0] ?? '') {
    case '':
      screen = <Dashboard />;
      break;
    case 'products':
      screen = seg[1] === 'new' ? <ProductEditor id={null} tab={seg[2] ?? 'details'} /> : seg[1] && /^\d+$/.test(seg[1]) ? <ProductEditor key={seg[1]} id={Number(seg[1])} tab={seg[2] ?? 'details'} /> : <Products trash={seg[1] === 'trash'} />;
      break;
    case 'categories':
      screen = <Categories />;
      break;
    case 'news':
      // A post's editor is keyed by its id: after "Save draft" the new post's address loads the stored post afresh.
      screen = seg[1] === 'new' ? <NewsEditor id={null} tab={seg[2] ?? 'details'} /> : seg[1] && /^\d+$/.test(seg[1]) ? <NewsEditor key={seg[1]} id={Number(seg[1])} tab={seg[2] ?? 'details'} /> : <NewsList trash={seg[1] === 'trash'} />;
      break;
    case 'enquiries':
      screen = seg[1] && /^\d+$/.test(seg[1]) ? <EnquiryDetail key={seg[1]} id={Number(seg[1])} /> : <Enquiries />;
      break;
    case 'subscribers':
      screen = isOwner ? <Subscribers /> : <Notice kind="warn">Only an owner can see subscribers.</Notice>;
      break;
    case 'users':
      screen = isOwner ? <Users /> : <Notice kind="warn">Only an owner can manage users.</Notice>;
      break;
    case 'settings':
      screen = isOwner ? <Settings /> : <Notice kind="warn">Only an owner can change settings.</Notice>;
      break;
    case 'activity':
      screen = <Activity />;
      break;
    case 'account':
      screen = <ChangePassword user={user} />;
      break;
    default:
      screen = <Notice kind="warn">This page doesn’t exist. <a href="#/">Go to the dashboard</a>.</Notice>;
  }

  const value = useMemo(() => ({ user, isOwner, signOut: onSignOut, refreshCounts, newEnquiries }), [user, isOwner, onSignOut, refreshCounts, newEnquiries]);
  const at = (p: string) => (p === '/' ? path === '/' : path === p || path.startsWith(p + '/'));

  return (
    <SessionContext.Provider value={value}>
      <a className="skip" href="#main" onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}>
        Skip to content
      </a>
      <div className="shell">
        <aside className="side">
          <a className="side__brand" href="#/">
            ERGLON <small>ADMIN</small>
          </a>
          <nav aria-label="Admin">
            <ul className="nav">
              <NavLink href="/" label="Dashboard" current={at('/')} />
              <NavLink href="/products" label="Products" current={at('/products')} />
              <NavLink href="/categories" label="Categories" current={at('/categories')} />
              <NavLink href="/news" label="News" current={at('/news')} />
              <NavLink href="/enquiries" label="Enquiries" current={at('/enquiries')} count={newEnquiries} />
              {isOwner ? <NavLink href="/subscribers" label="Subscribers" current={at('/subscribers')} /> : null}
              {isOwner ? <NavLink href="/users" label="Users" current={at('/users')} /> : null}
              {isOwner ? <NavLink href="/settings" label="Settings" current={at('/settings')} /> : null}
              <NavLink href="/activity" label="Activity" current={at('/activity')} />
            </ul>
          </nav>
          <div className="side__foot">
            <div className="side__user">
              <strong>{user.name}</strong>
              <span className="muted">{user.role === 'owner' ? 'Owner' : 'Editor'}</span>
            </div>
            <a className="btn btn--ghost btn--sm" href="#/account">
              Change password
            </a>
            <a className="btn btn--ghost btn--sm" href="/" target="_blank" rel="noopener">
              View website
            </a>
            <button type="button" className="btn btn--sm" onClick={onSignOut}>
              Sign out
            </button>
          </div>
        </aside>
        <main className="main" id="main" tabIndex={-1}>
          {screen}
        </main>
      </div>
    </SessionContext.Provider>
  );
}

function App() {
  const path = usePath();
  const [state, setState] = useState<SessionAnswer | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [expired, setExpired] = useState(false);
  // The session ended while the admin was open: a dialog over the screen asks to sign in again, and the screen keeps
  // its unsaved changes meanwhile.
  const [reauth, setReauth] = useState(false);
  // Who is signed in, for the listener below (it is added once).
  const userRef = useRef<AdminUser | null>(null);
  useEffect(() => {
    userRef.current = state?.user ?? null;
  });

  const load = useCallback(() => {
    setError(null);
    get<SessionAnswer>('session')
      .then((s) => {
        setCsrf(s.csrf);
        setState(s);
      })
      .catch(setError);
  }, []);
  useEffect(load, [load]);

  // api.ts sends admin:unauthorized for every 401, the keep-alive when the session has ended.
  useEffect(() => {
    const on = () => {
      const u = userRef.current;
      // Nobody is signed in: a failed sign-in answers 401 too, and requests still under way at a sign-out may.
      if (!u) return;
      if (!u.mustChangePassword) {
        // The screen stays with its work; the dialog signs in again over it. A failed sign-in in the dialog sends this
        // event again, which changes nothing.
        setReauth(true);
        return;
      }
      // The forced password change has nothing to keep: back to the sign-in screen.
      setState((s) => (s && s.user ? { ...s, user: null, csrf: null } : s));
      setExpired(true);
    };
    window.addEventListener('admin:unauthorized', on);
    return () => window.removeEventListener('admin:unauthorized', on);
  }, []);

  const signedIn = useCallback((user: AdminUser, csrf: string) => {
    setCsrf(csrf);
    setExpired(false);
    setState({ user, csrf, setupRequired: false });
  }, []);

  // Signed in again as the same user: ReauthDialog has set the token and said so. The screen stays as it is, typed text
  // included, to repeat what didn't finish.
  const reauthed = useCallback((user: AdminUser, csrf: string) => {
    setState((s) => (s ? { ...s, user, csrf } : s));
    setReauth(false);
  }, []);

  const signOut = useCallback(() => {
    post('session', { action: 'logout' })
      .catch(() => undefined)
      .finally(() => {
        setCsrf(null);
        setReauth(false);
        setState({ user: null, csrf: null, setupRequired: false });
        navigate('/', { replace: true, force: true });
        toast('You have signed out.');
      });
  }, []);

  if (error && !state) {
    return (
      <div className="auth">
        <div className="auth__card">
          <span className="auth__brand">ERGLON</span>
          <Notice kind="error">{errorText(error)}</Notice>
          <button type="button" className="btn btn--primary" onClick={load}>
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!state) {
    return (
      <div className="auth">
        <Loading />
      </div>
    );
  }
  if (state.setupRequired) return <Setup onDone={signedIn} />;
  if (!state.user) {
    const reset = /^\/reset\/([a-f0-9]{64})$/.exec(path);
    if (reset) return <Reset token={reset[1]} />;
    if (path === '/forgot') return <Forgot />;
    return <SignIn onDone={signedIn} expired={expired} />;
  }
  if (state.user.mustChangePassword) {
    return (
      <div className="auth">
        <div className="auth__card">
          <ChangePassword user={state.user} forced onDone={() => setState({ ...state, user: { ...state.user!, mustChangePassword: false } })} />
        </div>
      </div>
    );
  }
  // The same tree with and without the dialog, so the Shell (and the screen's work) stays mounted under it.
  return (
    <>
      <Shell user={state.user} path={path} onSignOut={signOut} />
      {reauth ? <ReauthDialog user={state.user} onDone={reauthed} onSignOut={signOut} /> : null}
    </>
  );
}

const el = document.getElementById('admin-root');
if (el)
  createRoot(el).render(
    <StrictMode>
      <App />
      <ConfirmHost />
      <ToastHost />
    </StrictMode>,
  );
